# orders/serializers.py
import logging
import traceback
from rest_framework import serializers
from django.db import transaction
from django.contrib.auth import get_user_model
from decimal import Decimal, ROUND_HALF_UP
import math
from .models import (
    Order, OrderItem, OrderUpdate, OrderAuditLog, ShippingMethod, OrderPayment,
    Coupon, ShippingTier, FreeShippingRule
)
from products.models import Product, Color, Size, DisplayUnit, CategoryMinimumOrderQuantity, Category
from products.serializers import ColorSerializer, SizeSerializer
from users.models import Address

User = get_user_model()
logger = logging.getLogger(__name__)


# ══════════════════════════════════════════════════════════════════
#  ORDER CREATION SERIALIZERS
# ══════════════════════════════════════════════════════════════════

class OrderItemCreateSerializer(serializers.Serializer):
    """Single item in an order — product or leftover_pack is ID/UUID string."""
    product        = serializers.UUIDField(required=False, allow_null=True)
    leftover_pack  = serializers.IntegerField(required=False, allow_null=True)
    item_type      = serializers.CharField(required=False, default='product')
    quantity       = serializers.IntegerField(min_value=1)
    unit_price     = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, allow_null=True)
    display_unit   = serializers.IntegerField(required=False, allow_null=True)
    unit_name      = serializers.CharField(max_length=120, allow_null=True, required=False, allow_blank=True)
    unit_factor    = serializers.DecimalField(max_digits=10, decimal_places=4, required=False, allow_null=True)
    base_unit_name = serializers.CharField(max_length=120, allow_null=True, required=False, allow_blank=True)
    color          = serializers.CharField(allow_null=True, required=False, allow_blank=True)
    size           = serializers.CharField(allow_null=True, required=False, allow_blank=True)

    def validate(self, data):
        item_type = data.get('item_type', 'product')
        if item_type == 'product':
            if not data.get('product'):
                raise serializers.ValidationError({"product": "Product ID is required for product items."})
            if not Product.objects.filter(id=data['product']).exists():
                raise serializers.ValidationError({"product": "Product does not exist."})
        elif item_type == 'pack':
            if not data.get('leftover_pack'):
                raise serializers.ValidationError({"leftover_pack": "Pack ID is required for leftover pack items."})
            from stores.models import LeftoverPack
            if not LeftoverPack.objects.filter(id=data['leftover_pack']).exists():
                raise serializers.ValidationError({"leftover_pack": "Leftover Pack does not exist."})
        else:
            raise serializers.ValidationError({"item_type": "Invalid item_type. Must be 'product' or 'pack'."})
        return data

    def validate_color(self, value):
        if not value:
            return None
            
        try:
            if str(value).isdigit():
                color_obj = Color.objects.filter(id=value).first()
                if color_obj:
                    return color_obj.id
                raise serializers.ValidationError(f"Color with ID '{value}' does not exist.")
            else:
                color_obj = Color.objects.filter(name__iexact=value).first()
                if color_obj:
                    return color_obj.id
                raise serializers.ValidationError(f"Color '{value}' does not exist.")
        except Exception as e:
            raise serializers.ValidationError(str(e))

    def validate_size(self, value):
        if not value:
            return None
            
        try:
            if str(value).isdigit():
                size_obj = Size.objects.filter(id=value).first()
                if size_obj:
                    return size_obj.id
                raise serializers.ValidationError(f"Size with ID '{value}' does not exist.")
            else:
                size_obj = Size.objects.filter(name__iexact=value).first()
                if size_obj:
                    return size_obj.id
                raise serializers.ValidationError(f"Size '{value}' does not exist.")
        except Exception as e:
            raise serializers.ValidationError(str(e))


class OrderCreateSerializer(serializers.Serializer):
    """
    Accepts inline address data from the frontend.
    No shipping_address FK or shipping_method FK required.
    """
    # ── Customer ──────────────────────────────────────────────────
    customer_name  = serializers.CharField(max_length=100)
    customer_email = serializers.EmailField()
    customer_phone = serializers.CharField(max_length=50)

    # ── Inline address ────────────────────────────────────────────
    street_address = serializers.CharField(max_length=255)
    city           = serializers.CharField(max_length=100)
    postcode       = serializers.CharField(max_length=20)

    # ── Store Selection ───────────────────────────────────────────
    fulfillment_store_id = serializers.IntegerField(required=False, allow_null=True)

    # ── Delivery ──────────────────────────────────────────────────
    delivery_date       = serializers.CharField(max_length=50,  required=False, allow_blank=True, default='')
    delivery_slot       = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')
    delivery_slot_label = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')

    # ── Payment ───────────────────────────────────────────────────
    payment_method = serializers.CharField(max_length=50, default='cash')
    card_number    = serializers.CharField(max_length=50, required=False, allow_blank=True, default='')
    card_expiry    = serializers.CharField(max_length=20, required=False, allow_blank=True, default='')
    card_cvv       = serializers.CharField(max_length=10, required=False, allow_blank=True, default='')

    # ── Coupon ────────────────────────────────────────────────────
    coupon_code = serializers.CharField(max_length=50, required=False, allow_blank=True, default='')

    # ── Items ─────────────────────────────────────────────────────
    items = OrderItemCreateSerializer(many=True)

    def validate_items(self, value):
        if not value:
            raise serializers.ValidationError("At least one item is required.")
        return value

    def create(self, validated_data):
        items_data  = validated_data.pop('items')
        coupon_code = validated_data.pop('coupon_code', '').strip()

        request = self.context.get('request')
        user    = request.user if request and request.user.is_authenticated else None

        with transaction.atomic():
            # ── Build cart ────────────────────────────────────────
            cart_subtotal = Decimal('0.00')
            cart_items    = []

            for item_data in items_data:
                item_type = item_data.get('item_type', 'product')
                qty       = item_data['quantity']
                
                user_type = getattr(user, 'user_type', 'CUSTOMER') if user else 'CUSTOMER'

                if item_type == 'product':
                    try:
                        product = Product.objects.get(id=item_data['product'])
                    except Product.DoesNotExist:
                        raise serializers.ValidationError(f"Product '{item_data['product']}' not found.")
                    
                    is_unlimited = False
                    if user_type == 'WHOLESALER':
                        is_unlimited = getattr(product, 'is_unlimited_wholesale_stock', False)
                        available_stock = product.wholesale_stock
                        stock_field = 'wholesale_stock'
                    elif user_type == 'RESTAURANT':
                        is_unlimited = getattr(product, 'is_unlimited_restaurant_stock', False)
                        available_stock = product.restaurant_stock
                        stock_field = 'restaurant_stock'
                    else:
                        is_unlimited = getattr(product, 'is_unlimited_stock', False)
                        available_stock = product.stock
                        stock_field = 'stock'

                    # Resolve DisplayUnit sub-unit multiplier safely from DB for ALL customer tiers
                    is_wholesale_tier = (
                        user_type in ('WHOLESALER', 'RESTAURANT')
                        or (user is not None and user.__class__.__name__ == 'WholesaleUser')
                    )
                    resolved_unit_name = ''
                    resolved_unit_factor = Decimal('1.0000')
                    resolved_base_unit = ''
                    display_unit_id = item_data.get('display_unit')

                    def _norm_unit(val):
                        s = (val or '').strip().lower()
                        if s.startswith('per '):
                            s = s[4:].strip()
                        return s

                    raw_base_unit = (
                        (product.restaurant_unit if user_type == 'RESTAURANT' else product.wholesale_unit)
                        if is_wholesale_tier
                        else product.unit
                    ) or product.wholesale_unit or product.unit or ''
                    resolved_base_unit = raw_base_unit.strip()

                    if display_unit_id:
                        du = DisplayUnit.objects.select_related('parent_unit').filter(id=display_unit_id).first()
                        if du is not None:
                            du_factor = Decimal(str(du.factor or '1')).quantize(Decimal('0.0001'))
                            # Match against product's base unit candidates (stripping leading "per ")
                            base_candidates = {
                                _norm_unit(product.unit),
                                _norm_unit(product.wholesale_unit) if is_wholesale_tier else '',
                                _norm_unit(product.restaurant_unit) if user_type == 'RESTAURANT' else '',
                                _norm_unit(resolved_base_unit),
                            }
                            base_candidates.discard('')

                            du_abbr = _norm_unit(du.abbreviation)
                            du_name = _norm_unit(du.name)
                            du_matches_base = bool(base_candidates) and (
                                (du_abbr and du_abbr in base_candidates)
                                or (du_name and du_name in base_candidates)
                            )
                            du_parent_matches_base = False
                            if du.parent_unit_id and base_candidates:
                                p_abbr = _norm_unit(du.parent_unit.abbreviation)
                                p_name = _norm_unit(du.parent_unit.name)
                                du_parent_matches_base = (
                                    (p_abbr and p_abbr in base_candidates)
                                    or (p_name and p_name in base_candidates)
                                )
                            du_is_global_sub = du.parent_unit_id is None and du_factor != Decimal('1.0000')

                            if du_matches_base:
                                resolved_unit_name = (du.abbreviation or du.name or '').strip()
                                resolved_unit_factor = Decimal('1.0000')
                            elif du_parent_matches_base or du_is_global_sub:
                                resolved_unit_name = (du.abbreviation or du.name or '').strip()
                                resolved_unit_factor = du_factor
                            else:
                                raise serializers.ValidationError(
                                    f"Selected unit '{du.name}' is not valid for '{product.name}'."
                                )
                    elif is_wholesale_tier and resolved_base_unit:
                        resolved_unit_name = resolved_base_unit

                    stock_to_deduct = (
                        qty if resolved_unit_factor == Decimal('1.0000')
                        else max(1, math.ceil(Decimal(qty) * resolved_unit_factor))
                    )

                    if not is_unlimited:
                        if available_stock is not None and available_stock < stock_to_deduct:
                            raise serializers.ValidationError(
                                f"Not enough stock for '{product.name}'. Available: {available_stock}, Required: {stock_to_deduct}"
                            )
                        
                        # Deduct stock
                        if available_stock is not None:
                            setattr(product, stock_field, max(0, available_stock - stock_to_deduct))
                            product.save(update_fields=[stock_field])
                    
                    # Always compute authoritative unit price on server for ANY sub-unit order
                    if resolved_unit_factor != Decimal('1.0000'):
                        if user_type == 'RESTAURANT':
                            res_disc = product.restaurant_discount_price
                            res_price = product.restaurant_price
                            if res_disc and res_disc > Decimal('0.00') and (not res_price or res_price == Decimal('0.00') or res_disc < res_price):
                                base_price = res_disc
                            elif res_price and res_price > Decimal('0.00'):
                                base_price = res_price
                            elif product.wholesale_discount_price and product.wholesale_discount_price > Decimal('0.00'):
                                base_price = product.wholesale_discount_price
                            elif product.wholesale_price and product.wholesale_price > Decimal('0.00'):
                                base_price = product.wholesale_price
                            elif product.discount_price and product.discount_price < product.price:
                                base_price = product.discount_price
                            else:
                                base_price = product.price
                        elif user_type == 'WHOLESALER' or (user is not None and user.__class__.__name__ == 'WholesaleUser'):
                            ws_disc = product.wholesale_discount_price
                            ws_price = product.wholesale_price
                            if ws_disc and ws_disc > Decimal('0.00') and (not ws_price or ws_price == Decimal('0.00') or ws_disc < ws_price):
                                base_price = ws_disc
                            elif ws_price and ws_price > Decimal('0.00'):
                                base_price = ws_price
                            elif product.discount_price and product.discount_price < product.price:
                                base_price = product.discount_price
                            else:
                                base_price = product.price
                        else:
                            if product.discount_price and product.discount_price < product.price:
                                base_price = product.discount_price
                            else:
                                base_price = product.price
                        unit_price = (base_price * resolved_unit_factor).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                    elif item_data.get('unit_price') is not None:
                        try:
                            unit_price = Decimal(str(item_data['unit_price']))
                        except Exception:
                            unit_price = product.price
                    elif user_type == 'WHOLESALER':
                        ws_disc = product.wholesale_discount_price
                        ws_price = product.wholesale_price
                        if ws_disc and ws_disc > Decimal('0.00') and (not ws_price or ws_price == Decimal('0.00') or ws_disc < ws_price):
                            unit_price = ws_disc
                        elif ws_price and ws_price > Decimal('0.00'):
                            unit_price = ws_price
                        elif product.discount_price and product.discount_price < product.price:
                            unit_price = product.discount_price
                        else:
                            unit_price = product.price
                    elif user_type == 'RESTAURANT':
                        res_disc = product.restaurant_discount_price
                        res_price = product.restaurant_price
                        if res_disc and res_disc > Decimal('0.00') and (not res_price or res_price == Decimal('0.00') or res_disc < res_price):
                            unit_price = res_disc
                        elif res_price and res_price > Decimal('0.00'):
                            unit_price = res_price
                        elif product.discount_price and product.discount_price < product.price:
                            unit_price = product.discount_price
                        else:
                            unit_price = product.price
                    else:
                        if product.discount_price and product.discount_price < product.price:
                            unit_price = product.discount_price
                        else:
                            unit_price = product.price
                    subtotal   = unit_price * qty
                    cart_subtotal += subtotal
                    cart_items.append({
                        'item_type':      'product',
                        'product':        product,
                        'quantity':       qty,
                        'unit_price':     unit_price,
                        'unit_name':      resolved_unit_name,
                        'unit_factor':    resolved_unit_factor,
                        'base_unit_name': resolved_base_unit,
                        'color_id':       item_data.get('color'),
                        'size_id':        item_data.get('size'),
                    })
                elif item_type == 'pack':
                    from stores.models import LeftoverPack
                    try:
                        pack = LeftoverPack.objects.get(id=item_data['leftover_pack'])
                    except LeftoverPack.DoesNotExist:
                        raise serializers.ValidationError(f"Pack '{item_data['leftover_pack']}' not found.")
                    
                    if pack.stock is not None and pack.stock < qty:
                        raise serializers.ValidationError(f"Not enough stock for '{pack.name}'. Available: {pack.stock}, Requested: {qty}")
                    
                    unit_price = pack.price
                    subtotal   = unit_price * qty
                    cart_subtotal += subtotal
                    cart_items.append({
                        'item_type':     'pack',
                        'leftover_pack': pack,
                        'quantity':      qty,
                        'unit_price':    unit_price,
                        'color_id':      None,
                        'size_id':       None,
                    })

            # ── Wholesale validation ──────────────────────────────
            is_wholesale = False
            if user:
                is_wholesale_user = (getattr(user, 'user_type', None) == 'WHOLESALER') or (user.__class__.__name__ == 'WholesaleUser')
                if is_wholesale_user:
                    is_approved = False
                    if user.__class__.__name__ == 'WholesaleUser':
                        is_approved = getattr(user, 'status', '').lower() == 'approved' or getattr(user, 'is_approved', False)
                    else:
                        profile = getattr(user, 'wholesaler_profile', None)
                        is_approved = profile and getattr(profile, 'approval_status', None) == 'APPROVED'
                        
                    if is_approved:
                        self._validate_wholesale_minimums(cart_items)
                        is_wholesale = True
                    else:
                        raise serializers.ValidationError("Your wholesaler account is not yet approved.")

            # ── Coupon ────────────────────────────────────────────
            product_discount = Decimal('0.00')
            applied_coupon = None
            if coupon_code:
                try:
                    coupon = Coupon.objects.prefetch_related('applicable_products').get(
                        code__iexact=coupon_code, active=True
                    )
                    coupon_cart_items = [
                        {
                            'product': str(i['product'].id) if i.get('item_type') == 'product' and i.get('product') else '',
                            'quantity': i['quantity'],
                        }
                        for i in cart_items
                    ]
                    is_valid, message = coupon.is_valid_for_cart(
                        coupon_cart_items,
                        user,
                        cart_subtotal,
                    )
                    if not is_valid:
                        raise serializers.ValidationError(f"Coupon error: {message}")

                    applicable_ids = {str(pid) for pid in coupon.applicable_products.values_list('id', flat=True)}
                    if applicable_ids:
                        qualifying_subtotal = sum(
                            (i['unit_price'] * i['quantity'] for i in cart_items
                             if i.get('item_type') == 'product' and i.get('product') and str(i['product'].id) in applicable_ids),
                            Decimal('0.00'),
                        )
                    else:
                        qualifying_subtotal = cart_subtotal

                    discounts        = coupon.calculate_discount(qualifying_subtotal)
                    raw_discount     = Decimal(str(round(discounts.get('product_discount', 0), 2)))
                    product_discount = min(cart_subtotal, max(Decimal('0.00'), raw_discount))
                    applied_coupon   = coupon
                except Coupon.DoesNotExist:
                    raise serializers.ValidationError("Invalid coupon code.")

            total_amount = max(Decimal('0.00'), cart_subtotal - product_discount)

            # ── Create Order ──────────────────────────────────────
            final_user = None
            final_wholesale_user = None
            
            if user:
                if user.__class__.__name__ == 'WholesaleUser':
                    final_wholesale_user = user
                else:
                    final_user = user

            fulfillment_store_id = validated_data.get('fulfillment_store_id')
            if not fulfillment_store_id and final_wholesale_user and getattr(final_wholesale_user, 'store_id', None):
                fulfillment_store_id = final_wholesale_user.store_id

            import random
            from django.utils import timezone
            tracking_num = f"TRK-{timezone.now().strftime('%Y%m%d')}-{random.randint(10000, 99999)}"

            order = Order.objects.create(
                user                = final_user,
                wholesale_user      = final_wholesale_user,
                customer_name       = validated_data['customer_name'],
                customer_email      = validated_data['customer_email'],
                customer_phone      = validated_data['customer_phone'],
                street_address      = validated_data.get('street_address', ''),
                city                = validated_data.get('city', ''),
                postcode            = validated_data.get('postcode', ''),
                payment_method      = validated_data.get('payment_method', 'cash'),
                card_number         = validated_data.get('card_number', ''),
                card_expiry         = validated_data.get('card_expiry', ''),
                card_cvv            = validated_data.get('card_cvv', ''),
                delivery_date       = validated_data.get('delivery_date', ''),
                delivery_slot_label = (
                    validated_data.get('delivery_slot_label', '')
                    or validated_data.get('delivery_slot', '')
                ),
                fulfillment_store_id = fulfillment_store_id,
                promo_discount      = product_discount,
                cart_subtotal       = cart_subtotal,
                total_amount        = total_amount,
                tracking_number     = tracking_num,
            )

            # ── Create OrderItems ─────────────────────────────────
            for item in cart_items:
                color = None
                size  = None
                if item.get('color_id'):
                    color = Color.objects.filter(id=item['color_id']).first()
                if item.get('size_id'):
                    size_val = item['size_id']
                    if isinstance(size_val, int) or str(size_val).isdigit():
                        size = Size.objects.filter(id=size_val).first()
                    elif isinstance(size_val, str) and size_val.strip():
                        from products.models import Size
                        size, _ = Size.objects.get_or_create(name=size_val.strip())

                if item.get('item_type') == 'product':
                    product = item['product']

                    OrderItem.objects.create(
                        order          = order,
                        product        = product,
                        quantity       = item['quantity'],
                        unit_price     = item['unit_price'],
                        unit_name      = item.get('unit_name', ''),
                        unit_factor    = item.get('unit_factor', Decimal('1.0000')),
                        base_unit_name = item.get('base_unit_name', ''),
                        color          = color,
                        size           = size,
                    )
                else:
                    pack = item['leftover_pack']

                    OrderItem.objects.create(
                        order         = order,
                        leftover_pack = pack,
                        quantity      = item['quantity'],
                        unit_price    = item['unit_price'],
                        color         = color,
                        size          = size,
                    )

            # ── Increment coupon usage count ──────────────────────
            if applied_coupon is not None:
                from django.db.models import F
                Coupon.objects.filter(pk=applied_coupon.pk).update(used_count=F('used_count') + 1)

            # ── Order log ─────────────────────────────────────────
            OrderUpdate.objects.create(
                order  = order,
                status = order.status,
                notes  = "Order placed successfully.",
            )

            # ── Send Notifications ────────────────────────────────────────
            from accounts.notifications import send_admin_notification
            
            # 1. Notify Admins about the new order
            try:
                send_admin_notification(
                    notification_type='admin_alert',
                    title='New Order Placed 🛍️',
                    message=f'Order #{order.order_number} has been placed. Total: €{order.total_amount}',
                    metadata={'orderNumber': str(order.order_number), 'icon': 'shopping_bag'}
                )
            except Exception as e:
                logger.error(f"Failed to send new order notification to admins: {e}")

            # 1.5 Notify Customer about the new order
            try:
                from accounts.notifications import send_order_status_notification
                send_order_status_notification(order)
            except Exception as e:
                logger.error(f"Failed to send new order notification to customer: {e}")

            # 2. Check if any product went out of stock to alert admins
            for item in cart_items:
                if item.get('item_type') == 'product':
                    product = item['product']
                    user_type = getattr(user, 'user_type', 'CUSTOMER') if user else 'CUSTOMER'
                    is_unlimited = False
                    if user_type == 'WHOLESALER':
                        is_unlimited = getattr(product, 'is_unlimited_wholesale_stock', False)
                        current_stock = product.wholesale_stock
                    elif user_type == 'RESTAURANT':
                        is_unlimited = getattr(product, 'is_unlimited_restaurant_stock', False)
                        current_stock = product.restaurant_stock
                    else:
                        is_unlimited = getattr(product, 'is_unlimited_stock', False)
                        current_stock = product.stock

                    if not is_unlimited and current_stock is not None and current_stock <= 0:
                        try:
                            send_admin_notification(
                                notification_type='out_of_stock',
                                title='Product Out of Stock ⚠️',
                                message=f'Product "{product.name}" is now out of stock after order #{order.order_number}.',
                                metadata={'productId': str(product.id), 'productName': product.name, 'icon': 'warning'}
                            )
                        except Exception as e:
                            logger.error(f"Failed to send out of stock notification for {product.name}: {e}")

            return order

    def _validate_wholesale_minimums(self, cart_items):
        from collections import defaultdict
        category_quantities = defaultdict(int)
        for item in cart_items:
            if item.get('item_type') == 'pack':
                continue
            product  = item['product']
            category = product.sub_category.category
            category_quantities[category] += item['quantity']

        errors = []
        for category, qty in category_quantities.items():
            try:
                req = CategoryMinimumOrderQuantity.objects.get(category=category)
                if qty < req.minimum_quantity:
                    errors.append(
                        f"'{category.name}' requires minimum {req.minimum_quantity} units "
                        f"(you have {qty})."
                    )
            except CategoryMinimumOrderQuantity.DoesNotExist:
                continue
        if errors:
            raise serializers.ValidationError(" | ".join(errors))


# ══════════════════════════════════════════════════════════════════
#  READ SERIALIZERS
# ══════════════════════════════════════════════════════════════════

class OrderUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model  = OrderUpdate
        fields = ['id', 'status', 'notes', 'timestamp']


class OrderAuditLogSerializer(serializers.ModelSerializer):
    action_display = serializers.CharField(source='get_action_display', read_only=True)

    class Meta:
        model = OrderAuditLog
        fields = [
            'id', 'order', 'order_number', 'order_item_id', 'product_name',
            'action', 'action_display', 'actor', 'actor_name', 'actor_email',
            'actor_role', 'changes', 'summary', 'reason', 'ip_address', 'created_at',
        ]


class OrderItemReadSerializer(serializers.ModelSerializer):
    product_name  = serializers.SerializerMethodField()
    product_image = serializers.SerializerMethodField()
    color_name    = serializers.CharField(source='color.name',     read_only=True)
    size_name     = serializers.SerializerMethodField()
    line_total    = serializers.SerializerMethodField()

    class Meta:
        model  = OrderItem
        fields = [
            'id', 'product', 'product_name', 'product_image', 'leftover_pack',
            'color', 'color_name', 'size', 'size_name',
            'quantity', 'unit_price', 'unit_name', 'unit_factor', 'base_unit_name',
            'box_count', 'weight', 'total_weight', 'line_total_override', 'fulfillment_notes',
            'line_total',
        ]

    def get_product_name(self, obj):
        if obj.product:
            if obj.product.variant:
                return f"{obj.product.name} ({obj.product.variant})"
            return obj.product.name
        if obj.leftover_pack:
            return f"Leftover Pack: {obj.leftover_pack.name}"
        return "Unknown"

    def get_product_image(self, obj):
        request = self.context.get('request')
        if obj.product and obj.product.thumbnail:
            url = obj.product.thumbnail.url
            return request.build_absolute_uri(url) if request else url
        if obj.leftover_pack and obj.leftover_pack.image:
            url = obj.leftover_pack.image.url
            return request.build_absolute_uri(url) if request else url
        return None

    def get_line_total(self, obj):
        if obj.line_total_override is not None:
            return str(obj.line_total_override)
        return str(obj.quantity * obj.unit_price)

    def get_size_name(self, obj):
        if obj.unit_name:
            return obj.unit_name
        if obj.size:
            return obj.size.name
        if obj.product and obj.product.unit:
            unit_str = obj.product.unit.lower()
            if unit_str.startswith('per '):
                return unit_str[4:].strip()
            return obj.product.unit
        return None


class OrderPaymentReadSerializer(serializers.ModelSerializer):
    payment_method_display = serializers.CharField(
        source='get_payment_method_display', read_only=True
    )

    class Meta:
        model  = OrderPayment
        fields = [
            'admin_account_number', 'sender_number', 'transaction_id',
            'payment_method', 'payment_method_display', 'created_at',
        ]


class OrderReadSerializer(serializers.ModelSerializer):
    items                  = OrderItemReadSerializer(many=True, read_only=True)
    payment                = OrderPaymentReadSerializer(read_only=True)
    updates                = OrderUpdateSerializer(many=True, read_only=True)
    status_display         = serializers.CharField(source='get_status_display',         read_only=True)
    payment_status_display = serializers.CharField(source='get_payment_status_display', read_only=True)
    is_wholesale_order     = serializers.SerializerMethodField()
    user_type              = serializers.SerializerMethodField()
    fulfillment_store_name = serializers.CharField(source='fulfillment_store.name', read_only=True, default=None)
    fulfillment_store_code = serializers.CharField(source='fulfillment_store.store_code', read_only=True, default=None)
    wholesale_id           = serializers.CharField(source='wholesale_user.wholesale_id', read_only=True, default=None)
    deleted_by_name        = serializers.CharField(source='deleted_by.name', read_only=True, default=None)

    # Writable fields for PATCH (admin status update)
    status         = serializers.CharField(required=False)
    payment_status = serializers.CharField(required=False)
    tracking_number = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    fulfillment_store = serializers.PrimaryKeyRelatedField(
        queryset=__import__('stores.models', fromlist=['Store']).Store.objects.all(),
        required=False, allow_null=True
    )

    class Meta:
        model  = Order
        fields = [
            'id', 'order_number', 'total_amount', 'cart_subtotal',
            'status', 'status_display', 'payment_status', 'payment_status_display',
            'customer_name', 'customer_email', 'customer_phone',
            'street_address', 'city', 'postcode',
            'payment_method', 'card_number', 'card_expiry', 'card_cvv', 
            'delivery_date', 'delivery_slot_label',
            'tracking_number', 'is_wholesale_order', 'user_type', 'fulfillment_store',
            'fulfillment_store_name', 'fulfillment_store_code', 'wholesale_id',
            'ordered_at', 'is_deleted', 'deleted_at', 'deleted_by_name', 'created_by_staff',
            'items', 'payment', 'updates',
        ]

    def get_is_wholesale_order(self, obj):
        if getattr(obj, 'is_wholesale_order', False) or obj.wholesale_user_id:
            return True
        if obj.user_id and getattr(obj.user, 'user_type', None) in ['WHOLESALER', 'RESTAURANT']:
            return True
        # Avoid DB query for guest checkout if possible, or assume False if no user attached
        # If necessary, the view should annotate this. For now, rely on user_id or wholesale_user_id
        return False

    def get_user_type(self, obj):
        if obj.wholesale_user_id:
            # We can use wholesale_user_id to infer it's a wholesale order. 
            # We don't have the exact user_type (WHOLESALER vs RESTAURANT) without a join,
            # but if wholesale_user is prefetched (select_related), we can access it safely.
            # However, we only have user and payment select_related right now.
            # To be safe and avoid N+1, we return 'WHOLESALER' as a fallback if wholesale_user is not loaded.
            try:
                # This won't query if select_related('wholesale_user') is used,
                # but it will if not. We'll catch it or return a fallback.
                return obj.wholesale_user.user_type
            except Exception:
                return 'WHOLESALER'
        if obj.user_id:
            return getattr(obj.user, 'user_type', 'CUSTOMER')
        return 'CUSTOMER'


# ══════════════════════════════════════════════════════════════════
#  PAYMENT CONFIRM SERIALIZER
# ══════════════════════════════════════════════════════════════════

class OrderPaymentCreateSerializer(serializers.Serializer):
    sender_number        = serializers.CharField(max_length=50)
    transaction_id       = serializers.CharField(max_length=100)
    payment_method       = serializers.ChoiceField(choices=OrderPayment.PaymentMethod.choices)
    admin_account_number = serializers.CharField(max_length=50, required=False)

    def validate_transaction_id(self, value):
        if OrderPayment.objects.filter(transaction_id=value).exists():
            raise serializers.ValidationError("Transaction ID already exists.")
        return value


# ══════════════════════════════════════════════════════════════════
#  SHIPPING SERIALIZERS
# ══════════════════════════════════════════════════════════════════

class ShippingTierSerializer(serializers.ModelSerializer):
    pricing_explanation = serializers.SerializerMethodField()
    applicable_range    = serializers.SerializerMethodField()

    class Meta:
        model  = ShippingTier
        fields = [
            'id', 'min_quantity', 'max_quantity', 'min_weight', 'max_weight',
            'pricing_type', 'base_price', 'has_incremental_pricing',
            'increment_per_unit', 'increment_unit_size', 'priority',
            'pricing_explanation', 'applicable_range',
        ]

    def get_pricing_explanation(self, obj):
        if obj.has_incremental_pricing:
            unit = "kg" if obj.pricing_type == 'weight' else "items"
            return f"Base: {obj.base_price} + {obj.increment_per_unit} per {obj.increment_unit_size} {unit}"
        return f"Fixed: {obj.base_price}"

    def get_applicable_range(self, obj):
        if obj.pricing_type == 'weight':
            r = f"{obj.min_weight}kg"
            return r + (f" - {obj.max_weight}kg" if obj.max_weight else "+")
        r = f"{obj.min_quantity}"
        return r + (f" - {obj.max_quantity} items" if obj.max_quantity else "+ items")


class ShippingMethodSerializer(serializers.ModelSerializer):
    title               = serializers.CharField(source='name', read_only=True)
    shipping_tiers      = ShippingTierSerializer(many=True, read_only=True)
    quantity_tiers      = serializers.SerializerMethodField()
    weight_tiers        = serializers.SerializerMethodField()
    shipping_categories = serializers.SerializerMethodField()

    class Meta:
        model  = ShippingMethod
        fields = [
            'id', 'title', 'name', 'description', 'price',
            'delivery_estimated_time', 'max_weight', 'max_quantity',
            'preferred_pricing_type', 'is_wholesale_only', 'shipping_tiers',
            'quantity_tiers', 'weight_tiers', 'shipping_categories',
        ]

    def get_quantity_tiers(self, obj):
        return ShippingTierSerializer(
            obj.shipping_tiers.filter(pricing_type='quantity'), many=True
        ).data

    def get_weight_tiers(self, obj):
        return ShippingTierSerializer(
            obj.shipping_tiers.filter(pricing_type='weight'), many=True
        ).data

    def get_shipping_categories(self, obj):
        return [
            {'id': c.id, 'name': c.name}
            for c in obj.shipping_categories.all()
        ]

    def to_representation(self, instance):
        rep = super().to_representation(instance)
        rep['quantity_pricing_examples'] = [
            {'quantity': q, 'price': str(instance.get_price_for_quantity(q))}
            for q in [1, 5, 10, 20]
        ]
        rep['weight_pricing_examples'] = [
            {'weight': w, 'price': str(instance.get_price_for_weight(w))}
            for w in [0.5, 1.0, 1.5, 2.0, 3.0]
        ]
        return rep


class ShippingCategorySerializer(serializers.ModelSerializer):
    allowed_shipping_methods = ShippingMethodSerializer(many=True, read_only=True)

    class Meta:
        model  = Category
        fields = ['id', 'name', 'allowed_shipping_methods']


class FreeShippingRuleSerializer(serializers.ModelSerializer):
    applicable_categories = ShippingCategorySerializer(many=True, read_only=True)

    class Meta:
        model  = FreeShippingRule
        fields = [
            'id', 'name', 'threshold_amount', 'applicable_categories',
            'applicable_products', 'active', 'created_at',
        ]


class FreeShippingRuleWriteSerializer(serializers.ModelSerializer):
    applicable_categories = serializers.PrimaryKeyRelatedField(
        many=True, queryset=Category.objects.all(), required=False
    )
    applicable_products = serializers.PrimaryKeyRelatedField(
        many=True, queryset=Product.objects.all(), required=False
    )

    class Meta:
        model  = FreeShippingRule
        fields = ['id', 'name', 'threshold_amount', 'applicable_categories', 'applicable_products', 'active']


# ══════════════════════════════════════════════════════════════════
#  COUPON SERIALIZERS
# ══════════════════════════════════════════════════════════════════
class CouponSerializer(serializers.ModelSerializer):
    type_display             = serializers.CharField(source='get_type_display', read_only=True)
    is_expired               = serializers.SerializerMethodField()
    is_valid_period          = serializers.SerializerMethodField()
    eligible_users_count     = serializers.SerializerMethodField()
    applicable_products_data = serializers.SerializerMethodField()

    class Meta:
        model  = Coupon
        fields = [
            'id', 'code', 'type', 'type_display',
            'discount_type', 'discount_percent', 'discount_amount',
            'min_quantity_required', 'min_cart_total',
            'usage_limit', 'used_count',
            'applicable_products', 'applicable_products_data',
            'target_user_type',
            'active', 'is_expired', 'is_valid_period',
            'eligible_users_count', 'created_at', 'valid_from', 'expires_at',
        ]
        read_only_fields = ['created_at', 'used_count']

    def validate_code(self, value):
        return value.strip().upper() if isinstance(value, str) else value

    def validate_target_user_type(self, value):
        if value is None:
            return None
        cleaned = str(value).strip().upper()
        if not cleaned:
            return None
        if cleaned == 'WHOLESALE':
            return 'WHOLESALER'
        return cleaned

    def get_is_expired(self, obj):
        try: return obj.is_expired()
        except: return False

    def get_is_valid_period(self, obj):
        try: return obj.is_valid_period()
        except: return True

    def get_eligible_users_count(self, obj):
        if obj.type == 'USER_SPECIFIC':
            return obj.eligible_users.count()
        return None

    def get_applicable_products_data(self, obj):
        return [{'id': p.id, 'name': p.name} for p in obj.applicable_products.all()]


class CouponValidationSerializer(serializers.Serializer):
    coupon_code = serializers.CharField(max_length=50)
    cart_items  = serializers.ListField(child=serializers.DictField())
    cart_total  = serializers.DecimalField(max_digits=10, decimal_places=2, required=False)
    user_id     = serializers.IntegerField(required=False)


# ══════════════════════════════════════════════════════════════════
#  LEGACY / ADMIN SERIALIZERS
# ══════════════════════════════════════════════════════════════════

class AddressSerializer(serializers.ModelSerializer):
    class Meta:
        model  = Address
        fields = '__all__'


class OrderItemSerializer(serializers.ModelSerializer):
    product = serializers.SerializerMethodField()
    color   = serializers.StringRelatedField()
    size    = serializers.StringRelatedField()

    class Meta:
        model  = OrderItem
        fields = ['id', 'product', 'leftover_pack', 'color', 'size', 'quantity', 'unit_price']

    def get_product(self, obj):
        if obj.product:
            if obj.product.variant:
                return f"{obj.product.name} ({obj.product.variant})"
            return obj.product.name
        if obj.leftover_pack:
            return f"Pack: {obj.leftover_pack.name}"
        return "Unknown"


class OrderPaymentSerializer(serializers.ModelSerializer):
    payment_method_display = serializers.CharField(
        source='get_payment_method_display', read_only=True
    )

    class Meta:
        model  = OrderPayment
        fields = [
            'id', 'order', 'admin_account_number', 'sender_number',
            'transaction_id', 'payment_method', 'payment_method_display',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['created_at', 'updated_at']


class ShippingTierWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model  = ShippingTier
        fields = [
            'id', 'shipping_method', 'min_quantity', 'max_quantity',
            'min_weight', 'max_weight', 'pricing_type', 'base_price',
            'has_incremental_pricing', 'increment_per_unit',
            'increment_unit_size', 'priority',
        ]


class ShippingMethodWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model  = ShippingMethod
        fields = [
            'id', 'name', 'description', 'price', 'delivery_estimated_time',
            'max_weight', 'max_quantity', 'preferred_pricing_type', 'is_active',
            'is_wholesale_only',
        ]


class ShippingCategoryWriteSerializer(serializers.ModelSerializer):
    allowed_shipping_methods = serializers.PrimaryKeyRelatedField(
        many=True, queryset=ShippingMethod.objects.all(), required=False
    )

    class Meta:
        model  = Category
        fields = ['id', 'name', 'allowed_shipping_methods']

    def create(self, validated_data):
        methods = validated_data.pop('allowed_shipping_methods', [])
        obj     = Category.objects.create(**validated_data)
        obj.allowed_shipping_methods.set(methods)
        return obj

    def update(self, instance, validated_data):
        if 'allowed_shipping_methods' in validated_data:
            instance.allowed_shipping_methods.set(
                validated_data.pop('allowed_shipping_methods')
            )
        return super().update(instance, validated_data)


class OrderSerializer(serializers.ModelSerializer):
    items           = OrderItemSerializer(many=True, read_only=True)
    updates         = OrderUpdateSerializer(many=True, read_only=True)
    payment         = OrderPaymentSerializer(read_only=True)
    shipping_method = ShippingMethodSerializer(read_only=True)
    shipping_address = AddressSerializer(read_only=True)
    is_wholesale_order = serializers.SerializerMethodField()
    user_type = serializers.SerializerMethodField()

    class Meta:
        model  = Order
        fields = [
            'id', 'order_number', 'total_amount', 'cart_subtotal', 'refunded_amount', 'status', 'payment_status',
            'payment_method', 'shipping_address', 'shipping_method', 'tracking_number', 'fulfillment_store',
            'ordered_at', 'items', 'updates', 'payment', 'is_wholesale_order', 'user_type'
        ]

    def get_is_wholesale_order(self, obj):
        if getattr(obj, 'is_wholesale_order', False) or obj.wholesale_user_id:
            return True
        if obj.user_id and getattr(obj.user, 'user_type', None) in ['WHOLESALER', 'RESTAURANT']:
            return True
        return False

    def get_user_type(self, obj):
        if obj.wholesale_user_id:
            return obj.wholesale_user.user_type
        if obj.user_id:
            return getattr(obj.user, 'user_type', 'CUSTOMER')
        return 'CUSTOMER'

from .models import Basket, BasketItem, CheckoutSession
from products.serializers import ProductSerializer

class BasketItemSerializer(serializers.ModelSerializer):
    product_details = ProductSerializer(source='product', read_only=True)
    subtotal = serializers.SerializerMethodField()

    class Meta:
        model = BasketItem
        fields = ['id', 'product', 'product_details', 'quantity', 'subtotal', 'added_at']
        read_only_fields = ['id', 'added_at', 'subtotal']

    def get_subtotal(self, obj):
        return obj.get_cost()

class BasketSerializer(serializers.ModelSerializer):
    items = BasketItemSerializer(many=True, read_only=True)
    subtotal = serializers.SerializerMethodField()
    
    class Meta:
        model = Basket
        fields = ['id', 'session_id', 'items', 'subtotal', 'created_at', 'updated_at']
        read_only_fields = ['id', 'session_id', 'created_at', 'updated_at', 'subtotal']

    def get_subtotal(self, obj):
        return obj.get_subtotal

class CheckoutSessionSerializer(serializers.ModelSerializer):
    class Meta:
        model = CheckoutSession
        fields = [
            'id', 'full_name', 'email_address', 'phone_number', 
            'street_address', 'city', 'postcode', 'delivery_date', 
            'delivery_slot_label', 'payment_method', 'coupon_code'
        ]
        read_only_fields = ['id']