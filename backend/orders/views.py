# orders/views.py
import logging
import traceback
from decimal import Decimal
from rest_framework import viewsets, permissions, status, generics, serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response
from rest_framework.pagination import PageNumberPagination
from rest_framework.filters import SearchFilter
from django_filters.rest_framework import DjangoFilterBackend
from django.db import transaction
from django.utils import timezone
from django.shortcuts import get_object_or_404
from django.db.models import Q
from django.template.loader import render_to_string
from django.http import HttpResponse
from products.models import Product, Category
from .models import (
    Order, ShippingMethod, OrderPayment, Coupon, OrderItem, OrderUpdate, OrderAuditLog,
    FreeShippingRule, ShippingTier
)
from .serializers import (
    OrderSerializer, ShippingMethodSerializer, OrderPaymentSerializer,
    OrderCreateSerializer, OrderReadSerializer, OrderAuditLogSerializer, CouponSerializer, CouponValidationSerializer,
    ShippingCategorySerializer, FreeShippingRuleSerializer, FreeShippingRuleWriteSerializer,
    ShippingTierSerializer,
    ShippingTierWriteSerializer, ShippingMethodWriteSerializer, ShippingCategoryWriteSerializer,
)
from users.permissions import IsCustomerForOrder, ReadOnlyOrIsAdmin

logger = logging.getLogger(__name__)


class StandardResultsSetPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100

@api_view(['POST'])
@permission_classes([permissions.AllowAny])
def analyze_cart_shipping(request):
    """
    Advanced cart and shipping analysis API
    Analyzes cart items to determine:
    - Available shipping methods based on product shipping categories
    - Free shipping eligibility
    - Shipping costs with quantity-based pricing
    - Whether split shipping is required
    
    POST /api/analyze-cart-shipping/
    Body: {
        "cart_items": [
            {"product_id": "uuid", "quantity": 2},
            ...
        ]
    }
    """
    try:
        cart_items = request.data.get('cart_items', [])
        if not cart_items:
            return Response({
                'error': 'cart_items is required'
            }, status=status.HTTP_400_BAD_REQUEST)
        
        # Extract and validate IDs from cart items
        product_ids = []
        leftover_pack_ids = []
        invalid_items = []
        
        for item in cart_items:
            product_id = item.get('product_id') or item.get('productId') or item.get('id') or item.get('uuid')
            leftover_pack_id = item.get('leftover_pack_id') or item.get('leftoverPackId')
            
            if product_id:
                product_id_str = str(product_id)
                try:
                    import uuid
                    uuid.UUID(product_id_str)
                    product_ids.append(product_id_str)
                except (ValueError, TypeError):
                    invalid_items.append({
                        **item,
                        'error': f'Invalid product ID format: {product_id}. Expected UUID.',
                        'received_type': 'invalid'
                    })
            elif leftover_pack_id:
                try:
                    leftover_pack_ids.append(int(leftover_pack_id))
                except (ValueError, TypeError):
                    invalid_items.append({
                        **item,
                        'error': f'Invalid leftover_pack ID format: {leftover_pack_id}. Expected Integer.',
                        'received_type': 'invalid'
                    })
            else:
                invalid_items.append(item)
        
        if not product_ids and not leftover_pack_ids:
            return Response({
                'error': 'No valid product IDs or leftover pack IDs found in cart items',
                'invalid_items': invalid_items,
            }, status=status.HTTP_400_BAD_REQUEST)
            
        if invalid_items:
            logger.warning(f"Some cart items have invalid IDs: {invalid_items}")
        
        # Fetch products
        products = Product.objects.select_related(
            'shipping_category',
            'shop',
            'brand',
            'sub_category',
            'sub_category__category'
        ).prefetch_related(
            'shipping_category__allowed_shipping_methods',
            'shipping_category__allowed_shipping_methods__shipping_tiers'
        ).filter(id__in=product_ids)
        product_lookup = {str(p.id): p for p in products}

        # Fetch leftover packs
        from stores.models import LeftoverPack
        leftover_packs = LeftoverPack.objects.select_related('shipping_category').filter(id__in=leftover_pack_ids) if leftover_pack_ids else []
        leftover_pack_lookup = {p.id: p for p in leftover_packs}
        
        # Calculate cart totals
        cart_subtotal = Decimal('0')
        total_quantity = 0
        total_weight = Decimal('0')
        
        shipping_categories = set()
        cart_analysis = []
        missing_items = []
        
        for item in cart_items:
            quantity = item.get('quantity', 1)
            
            product_id_raw = item.get('product_id') or item.get('productId') or item.get('id') or item.get('uuid')
            product_id = str(product_id_raw) if product_id_raw else None
            
            leftover_pack_id_raw = item.get('leftover_pack_id') or item.get('leftoverPackId')
            leftover_pack_id = int(leftover_pack_id_raw) if leftover_pack_id_raw else None

            if product_id and product_id in product_lookup:
                product = product_lookup[product_id]
                item_total = product.price * quantity
                cart_subtotal += item_total
                total_quantity += quantity
                
                item_weight = Decimal('0')
                if product.weight:
                    item_weight = product.weight * quantity
                    total_weight += item_weight

                if product.shipping_category:
                    shipping_categories.add(product.shipping_category.id)

                cart_analysis.append({
                    'product_id': product_id,
                    'leftover_pack_id': None,
                    'product_name': product.name,
                    'quantity': quantity,
                    'unit_price': str(product.price),
                    'item_total': str(item_total),
                    'unit_weight': str(product.weight) if product.weight else '0.00',
                    'item_weight': str(item_weight),
                    'shipping_category': product.shipping_category.name if product.shipping_category else None,
                    'shipping_category_id': product.shipping_category.id if product.shipping_category else None,
                })
            elif leftover_pack_id and leftover_pack_id in leftover_pack_lookup:
                lp = leftover_pack_lookup[leftover_pack_id]
                item_total = lp.price * quantity
                cart_subtotal += item_total
                total_quantity += quantity

                item_weight = Decimal('0')
                if getattr(lp, 'weight', None):
                    item_weight = lp.weight * quantity
                    total_weight += item_weight

                if lp.shipping_category:
                    shipping_categories.add(lp.shipping_category.id)

                cart_analysis.append({
                    'product_id': None,
                    'leftover_pack_id': leftover_pack_id,
                    'product_name': lp.name,
                    'quantity': quantity,
                    'unit_price': str(lp.price),
                    'item_total': str(item_total),
                    'unit_weight': str(lp.weight) if getattr(lp, 'weight', None) else '0.00',
                    'item_weight': str(item_weight),
                    'shipping_category': lp.shipping_category.name if lp.shipping_category else None,
                    'shipping_category_id': lp.shipping_category.id if lp.shipping_category else None,
                })
            else:
                missing_items.append(item)
        
        
        # Determine available shipping methods
        available_methods = []
        requires_split_shipping = False
        
        if not shipping_categories:
            # No specific shipping categories - use all active methods
            available_methods = ShippingMethod.objects.filter(is_active=True)
        elif len(shipping_categories) == 1:
            # Single shipping category - use its allowed methods
            category = Category.objects.prefetch_related(
                'allowed_shipping_methods__shipping_tiers'
            ).get(id=list(shipping_categories)[0])
            available_methods = category.allowed_shipping_methods.filter(is_active=True)
        else:
            # Multiple shipping categories - attempt intersection, but be resilient if some categories
            # have no explicitly configured allowed methods. In such a case we treat those categories
            # as "wildcards" (i.e., they don't constrain the available set) instead of eliminating
            # all options.
            category_objects = Category.objects.prefetch_related('allowed_shipping_methods').filter(id__in=shipping_categories)

            all_active_method_ids = set(ShippingMethod.objects.filter(is_active=True).values_list('id', flat=True))
            method_sets = []
            wildcard_present = False
            for category in category_objects:
                ids = set(category.allowed_shipping_methods.filter(is_active=True).values_list('id', flat=True))
                if not ids:
                    # No explicit methods configured -> treat as wildcard (no restriction)
                    wildcard_present = True
                else:
                    method_sets.append(ids)

            if not method_sets:
                # All categories were wildcards (no allowed methods configured), fallback to all active methods
                available_methods = ShippingMethod.objects.filter(is_active=True).prefetch_related('shipping_tiers')
            else:
                # Compute intersection among configured sets
                common_ids = set.intersection(*method_sets) if method_sets else set()
                if wildcard_present:
                    # Wildcard categories mean we don't further restrict beyond intersection of configured ones
                    common_candidate_ids = common_ids if common_ids else set.union(*method_sets)
                else:
                    common_candidate_ids = common_ids

                if common_candidate_ids:
                    available_methods = ShippingMethod.objects.filter(id__in=common_candidate_ids, is_active=True).prefetch_related('shipping_tiers')
                else:
                    # No overlap. Mark split shipping and provide union (or all active if union empty)
                    requires_split_shipping = True
                    union_ids = set.union(*method_sets) if method_sets else set()
                    if not union_ids:
                        union_ids = all_active_method_ids  # extreme fallback
                    available_methods = ShippingMethod.objects.filter(id__in=union_ids, is_active=True).prefetch_related('shipping_tiers')
        
        # Filter wholesale specific methods if not wholesale context
        is_wholesale_context = False
        if hasattr(request, 'auth') and getattr(request.auth, 'get', None):
            is_wholesale_context = request.auth.get('is_wholesale') == True
            
        if not is_wholesale_context:
            available_methods = [m for m in available_methods if not getattr(m, 'is_wholesale_only', False)]
            
        # Apply quantity and weight constraints and collect constraint violations
        filtered_methods = []
        constraint_violations = []
        
        for method in available_methods:
            method_violations = []
            
            # Check quantity constraint
            if method.max_quantity and total_quantity > method.max_quantity:
                method_violations.append({
                    'type': 'quantity_exceeded',
                    'message': f'Maximum quantity for {method.name} is {method.max_quantity} items. Your cart has {total_quantity} items.',
                    'current_value': total_quantity,
                    'max_allowed': method.max_quantity,
                    'method_name': method.name
                })
            
            # Check weight constraint
            if method.max_weight and total_weight > method.max_weight:
                method_violations.append({
                    'type': 'weight_exceeded',
                    'message': f'Maximum weight for {method.name} is {method.max_weight}kg. Your cart weighs {total_weight}kg.',
                    'current_value': float(total_weight),
                    'max_allowed': float(method.max_weight),
                    'method_name': method.name
                })
            
            # If method has violations, add to violations list but don't include in available methods
            if method_violations:
                constraint_violations.extend(method_violations)
                continue
            
            # Calculate price based on method's preferred pricing type
            if method.preferred_pricing_type == 'weight':
                shipping_price = method.get_price_for_weight(total_weight)
                pricing_method_used = 'weight'
            else:
                shipping_price = method.get_price_for_quantity(total_quantity)
                pricing_method_used = 'quantity'
            
            filtered_methods.append({
                'id': method.id,
                'name': method.name,
                'description': method.description,
                'base_price': str(method.price),
                'calculated_price': str(shipping_price),
                'delivery_estimated_time': method.delivery_estimated_time,
                'max_weight': str(method.max_weight) if method.max_weight else None,
                'max_quantity': method.max_quantity,
                'preferred_pricing_type': method.preferred_pricing_type,
                'pricing_method_used': pricing_method_used,
                'tier_applied': shipping_price != method.price,
            })
        
        # Check free shipping eligibility
        free_shipping_eligible = False
        qualifying_free_rule = None
        
        active_rules = FreeShippingRule.objects.filter(
            active=True, 
            threshold_amount__lte=cart_subtotal
        ).prefetch_related('applicable_categories').order_by('-threshold_amount')
        
        for rule in active_rules:
            # Check if rule applies to cart's shipping categories
            if rule.applicable_categories.count() == 0:
                # Rule applies to all categories
                free_shipping_eligible = True
                qualifying_free_rule = {
                    'id': rule.id,
                    'threshold_amount': str(rule.threshold_amount),
                    'applies_to': 'All categories'
                }
                break
            else:
                # Check if any cart shipping category matches rule categories
                rule_category_ids = set(rule.applicable_categories.values_list('id', flat=True))
                if shipping_categories.intersection(rule_category_ids):
                    free_shipping_eligible = True
                    qualifying_free_rule = {
                        'id': rule.id,
                        'threshold_amount': str(rule.threshold_amount),
                        'applies_to': f"{rule.applicable_categories.count()} specific categories"
                    }
                    break
        
        # If free shipping is eligible, add/modify a free method
        if free_shipping_eligible:
            free_method = {
                'id': 'free',
                'name': 'Free Shipping',
                'description': f'Free shipping (order over ৳{float(qualifying_free_rule["threshold_amount"]) * 110:,.0f})',
                'base_price': '0.00',
                'calculated_price': '0.00',
                'delivery_estimated_time': 'Standard delivery time',
                'max_weight': None,
                'max_quantity': None,
                'tier_applied': False,
                'is_free_shipping_rule': True,
            }
            filtered_methods.insert(0, free_method)  # Add free shipping as first option
        
        response_payload = {
            'success': True,
            'cart_analysis': {
                'items': cart_analysis,
                'subtotal': str(cart_subtotal),
                'total_quantity': total_quantity,
                'total_weight': str(total_weight),
                'shipping_categories_count': len(shipping_categories),
                'shipping_category_ids': list(shipping_categories),
            },
            'shipping_analysis': {
                'requires_split_shipping': requires_split_shipping,
                'available_methods_count': len(filtered_methods),
                'available_methods': filtered_methods,
                'free_shipping_eligible': free_shipping_eligible,
                'qualifying_free_rule': qualifying_free_rule,
                'constraint_violations': constraint_violations,
            },
            'recommendations': {
                'can_single_shipment': not requires_split_shipping,
                'optimal_method': filtered_methods[0] if filtered_methods else None,
                'savings_with_free_shipping': str(min([Decimal(m['calculated_price']) for m in filtered_methods if not m.get('is_free_shipping_rule', False)], default=Decimal('0'))) if free_shipping_eligible else None,
            }
        }
        if missing_products:
            # Indicate some products were missing; frontend can purge them
            response_payload['missing_products'] = missing_products
            response_payload['partial'] = True
            response_payload['message'] = 'Some products were not found and were skipped.'

        return Response(response_payload, status=status.HTTP_200_OK)
        
    except Exception as e:
        logger.error(f"Error in analyze_cart_shipping: {str(e)}", exc_info=True)
        return Response({
            'error': f'Internal server error: {str(e)}'
        }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

class OrderViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows users to view and create orders.
    Only customers can create orders, but they can only view their own orders.
    Admins can view all orders.
    """
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    lookup_field = 'order_number'

    def get_serializer_class(self):
        """
        Return the appropriate serializer class based on the action.
        """
        if self.action == 'create':
            return OrderCreateSerializer
        elif self.action in ['list', 'retrieve', 'update', 'partial_update']:
            return OrderReadSerializer
        return OrderSerializer

    def get_permissions(self):
        """
        Instantiates and returns the list of permissions that this view requires.
        """
        if self.action in ['create', 'confirm_payment', 'submit_order', 'retrieve']:
            # Allow both authenticated and unauthenticated users to create orders, confirm payments, and view order confirmation
            permission_classes = [permissions.AllowAny]
        elif self.action in ['list', 'update', 'partial_update', 'destroy']:
            # Require authentication for viewing list or modifying orders
            permission_classes = [permissions.IsAuthenticated]
        else:
            permission_classes = [permissions.IsAuthenticated]
        
        return [permission() for permission in permission_classes]

    def check_permissions(self, request):
        super().check_permissions(request)
        user = request.user
        if not user or not user.is_authenticated:
            return

        # ── STAFF ONLY: check StaffProfile order permissions ──────────────
        # This runs EXCLUSIVELY for users with user_type == 'STAFF'.
        # Admins (user_type='ADMIN' or is_superuser=True) are NEVER affected.
        user_type = str(getattr(user, 'user_type', '') or '').upper()
        if user_type != 'STAFF':
            return

        try:
            profile = user.staff_profile
        except Exception:
            return

        if self.action in ['create', 'confirm_payment', 'submit_order']:
            if not profile.can_create_orders:
                self.permission_denied(request, message="You do not have permission to create orders.")
        elif self.action in ['update', 'partial_update']:
            if not (profile.can_change_order_status or profile.can_update_orders):
                self.permission_denied(request, message="You do not have permission to update orders or change order status.")
        elif self.action == 'destroy':
            if not profile.can_delete_orders:
                self.permission_denied(request, message="You do not have permission to delete orders.")

    def get_queryset(self):
        """
        Custom queryset logic:
        - If 'user' query param is provided, filter by user id (API usage) - but only allow if admin or own user
        - If 'order_number' query param is provided, filter by order_number (API usage)
        - Otherwise, for authenticated users, show only their own orders
        - For admin users, can see all orders when no specific filter is applied
        """
        queryset = Order.objects.select_related(
            'user',
            'wholesale_user',
            'shipping_address',
            'shipping_method',
            'payment',
            'deleted_by',
        ).prefetch_related(
            'items__product',
            'items__product__additional_images',
            'items__color',
            'items__size',
            'updates'
        )
        if self.action in ('trash', 'restore', 'permanent_delete', 'empty_trash'):
            queryset = queryset.filter(is_deleted=True)
        else:
            queryset = queryset.filter(is_deleted=False)
        user_param = self.request.query_params.get('user')
        order_number_param = self.request.query_params.get('order_number')
        payment_method_param = self.request.query_params.get('payment_method')
        user = self.request.user

        if payment_method_param:
            queryset = queryset.filter(payment_method=payment_method_param)


        # Check for wholesale token
        is_wholesale_token = False
        if hasattr(self.request, 'auth') and getattr(self.request.auth, 'get', None):
            is_wholesale_token = self.request.auth.get('is_wholesale') == True

        # API: filter by user id if provided
        if user_param:
            # Security check: only allow admin to fetch any user's orders, or users to fetch their own
            # NOTE: STAFF users are explicitly excluded from admin access — they have their own permission system
            is_admin = not is_wholesale_token and user.is_authenticated and (
                (hasattr(user, 'user_type') and user.user_type == 'ADMIN' and getattr(user, 'user_type', '') != 'STAFF') or 
                (user.is_superuser and getattr(user, 'user_type', '') != 'STAFF')
            )
            
            is_staff_user = user.is_authenticated and (getattr(user, 'user_type', '') == 'STAFF' or hasattr(user, 'staff_profile'))
            
            if is_admin:
                # Admin can filter by any user ID
                queryset = queryset.filter(user__id=user_param)
            elif is_staff_user:
                try:
                    staff_store = user.staff_profile.store
                    if staff_store:
                        queryset = queryset.filter(user__id=user_param, items__product__stores=staff_store).distinct()
                    else:
                        return queryset.none()
                except Exception:
                    return queryset.none()
            elif user.is_authenticated and not is_wholesale_token and str(user.id) == str(user_param):
                # Users can fetch their own orders, including guest orders by email
                from django.db.models import Q
                queryset = queryset.filter(
                    Q(user__id=user_param) | Q(customer_email=user.email, user__isnull=True)
                )
            else:
                # Unauthorized access attempt - return empty queryset
                return queryset.none()
        # API: filter by order_number if provided  
        elif order_number_param:
            queryset = queryset.filter(order_number=order_number_param)
            # Additional security: non-admin users can only see their own orders
            # NOTE: STAFF users are explicitly excluded — they have their own permission system
            is_admin = not is_wholesale_token and user.is_authenticated and (
                (hasattr(user, 'user_type') and user.user_type == 'ADMIN' and getattr(user, 'user_type', '') != 'STAFF') or 
                (user.is_superuser and getattr(user, 'user_type', '') != 'STAFF')
            )
            is_staff_user = user.is_authenticated and (getattr(user, 'user_type', '') == 'STAFF' or hasattr(user, 'staff_profile'))
            if not is_admin:
                if is_staff_user:
                    try:
                        staff_store = user.staff_profile.store
                        if staff_store:
                            queryset = queryset.filter(items__product__stores=staff_store).distinct()
                        else:
                            queryset = queryset.none()
                    except Exception:
                        queryset = queryset.none()
                elif is_wholesale_token:
                    wholesale_email = self.request.auth.get('email')
                    queryset = queryset.filter(customer_email=wholesale_email)
                else:
                    queryset = queryset.filter(user=user)

        # If no filter params, apply default logic
        else:
            # If it's a retrieve action, allow access to the queryset so get_object can find it by order_number
            if self.action == 'retrieve':
                return queryset

            # Check if user is admin
            # NOTE: STAFF users are explicitly excluded from admin access — they use staff-specific permission checks
            is_admin = not is_wholesale_token and user.is_authenticated and (
                (hasattr(user, 'user_type') and user.user_type == 'ADMIN' and getattr(user, 'user_type', '') != 'STAFF') or 
                (user.is_superuser and getattr(user, 'user_type', '') != 'STAFF')
            )
            
            # STAFF users can see all orders (for tracking/managing), but only through staff permission system
            is_staff_user = user.is_authenticated and (getattr(user, 'user_type', '') == 'STAFF' or hasattr(user, 'staff_profile'))
            
            if is_admin:
                # Admin can see all orders
                return queryset.order_by('-ordered_at')
            
            if is_staff_user:
                # Staff can only see orders that contain products from their assigned store
                try:
                    staff_store = user.staff_profile.store
                    if staff_store:
                        return queryset.filter(items__product__stores=staff_store).distinct().order_by('-ordered_at')
                except Exception:
                    pass
                # If staff has no store or profile, return none
                return queryset.none()
            
            if is_wholesale_token:
                wholesale_email = self.request.auth.get('email')
                return queryset.filter(customer_email=wholesale_email).order_by('-ordered_at')
            
            # If not authenticated, return empty queryset
            if not user.is_authenticated:
                return queryset.none()
            
            # For regular users, show orders where user matches OR email matches (for guest orders)
            # This allows users to see orders they placed before logging in
            from django.db.models import Q
            
            queryset = queryset.filter(
                Q(user=user) | Q(customer_email=user.email, user__isnull=True)
            ).filter(is_hidden_from_customer=False).order_by('-ordered_at')

        return queryset

    def list(self, request, *args, **kwargs):
        """
        Custom list method to handle order listing with proper error handling
        """
        try:
            # Add debugging information
            logger.info(f"Orders list request from user: {request.user}")
            logger.info(f"User authenticated: {request.user.is_authenticated}")
            logger.info(f"Query params: {request.query_params}")
            
            queryset = self.get_queryset()
            logger.info(f"Orders queryset count: {queryset.count()}")
            
            serializer = self.get_serializer(queryset, many=True)
            
            # Add context for serializer to build absolute URLs
            serializer.context['request'] = request
            
            orders_data = serializer.data
            logger.info(f"Serialized orders count: {len(orders_data)}")
            
            return Response(orders_data, status=status.HTTP_200_OK)
            
        except Exception as e:
            logger.exception(f"Error fetching orders: {str(e)}")
            return Response({
                'error': f'Failed to fetch orders: {str(e)}',
                'detail': 'There was an error retrieving your orders. Please try again.'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def retrieve(self, request, *args, **kwargs):
        """
        Custom retrieve method with proper error handling
        """
        try:
            instance = self.get_object()
            serializer = self.get_serializer(instance)
            
            # Add context for serializer to build absolute URLs
            serializer.context['request'] = request
            
            return Response(serializer.data, status=status.HTTP_200_OK)
            
        except Exception as e:
            logger.exception(f"Error fetching order: {str(e)}")
            return Response({
                'error': f'Failed to fetch order: {str(e)}',
                'detail': 'There was an error retrieving the order details. Please try again.'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=True, methods=['post'], url_path='decrease-item-quantity')
    def decrease_item_quantity(self, request, order_number=None):
        """
        Allows an admin to decrease the quantity of an order item.
        Expects payload: { "item_id": 123 }
        """
        user = request.user
        
        # Check permissions: user must be staff/admin
        if not user.is_authenticated or not (user.is_staff or getattr(user.profile, 'role', '') == 'admin'):
            return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
            
        order = self.get_object()
        item_id = request.data.get('item_id')
        
        if not item_id:
            return Response({'error': 'item_id is required'}, status=status.HTTP_400_BAD_REQUEST)
            
        try:
            item = order.items.get(id=item_id)
        except OrderItem.DoesNotExist:
            return Response({'error': 'Order item not found'}, status=status.HTTP_404_NOT_FOUND)
            
        if item.quantity <= 1:
            return Response({'error': 'Quantity cannot be decreased further.'}, status=status.HTTP_400_BAD_REQUEST)
            
        # Decrease quantity
        item.quantity -= 1
        item.save()
        
        from decimal import Decimal
        
        # Ensure values are Decimals to prevent TypeError between float and Decimal
        unit_price = Decimal(str(item.unit_price or 0))
        cart_subtotal = Decimal(str(order.cart_subtotal or 0))
        total_amount = Decimal(str(order.total_amount or 0))
        refunded_amount = Decimal(str(order.refunded_amount or 0))
        
        # Recalculate totals
        order.cart_subtotal = cart_subtotal - unit_price
        order.total_amount = total_amount - unit_price
        order.refunded_amount = refunded_amount + unit_price
        order.save()
        
        # Send an email notification to the customer
        from django.core.mail import send_mail
        from django.conf import settings
        
        customer_email = order.customer_email or (order.user.email if order.user else None)
        if customer_email:
            item_name = item.product.name if item.product else "a product"
            subject = f"Important Update Regarding Your Order {order.order_number}"
            
            # Plain text fallback
            message = (
                f"Dear Customer,\n\n"
                f"We are sorry to inform you that 1 quantity of '{item_name}' from your order {order.order_number} "
                f"was unable to be fulfilled and has been removed from your order.\n\n"
                f"Amount Deducted: €{unit_price}\n"
                f"Updated Total Amount: €{order.total_amount}\n\n"
                f"We have adjusted your bill accordingly and any excess payment will be refunded.\n\n"
                f"We sincerely apologize for any inconvenience this may cause.\n\n"
                f"Best regards,\n"
                f"The Frutos Team"
            )
            
            # Professional HTML formatting
            html_message = f"""
            <html>
            <body style="font-family: Arial, sans-serif; color: #333; line-height: 1.6; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #eaeaea; border-radius: 8px;">
                <h2 style="color: #2c3e50; border-bottom: 2px solid #f0f0f0; padding-bottom: 10px;">Order Update: {order.order_number}</h2>
                <p>Dear Customer,</p>
                <p>We are reaching out to sincerely apologize as we are unable to fulfill <strong>1 quantity</strong> of the following item from your recent order:</p>
                <p style="background-color: #f9f9f9; padding: 12px; border-left: 4px solid #e74c3c; font-weight: bold; margin: 15px 0;">
                    Item: {item_name}
                </p>
                <p>This item has been removed from your order, and your bill has been adjusted accordingly.</p>
                
                <table style="width: 100%; border-collapse: collapse; margin: 20px 0; background-color: #fcfcfc;">
                    <tr>
                        <td style="padding: 10px; border: 1px solid #eee;"><strong>Amount Deducted</strong></td>
                        <td style="padding: 10px; border: 1px solid #eee; color: #e74c3c; font-weight: bold;">- €{unit_price}</td>
                    </tr>
                    <tr>
                        <td style="padding: 10px; border: 1px solid #eee;"><strong>New Order Total</strong></td>
                        <td style="padding: 10px; border: 1px solid #eee; color: #27ae60; font-weight: bold; font-size: 1.1em;">€{order.total_amount}</td>
                    </tr>
                </table>
                
                <p>If you have already paid for this order, the deducted amount will be refunded to your original payment method.</p>
                <p>We deeply regret any inconvenience this may have caused and appreciate your understanding.</p>
                <br>
                <p>Warm regards,<br><strong>The Frutos Team</strong></p>
            </body>
            </html>
            """
            
            try:
                send_mail(
                    subject=subject,
                    message=message,
                    from_email=settings.DEFAULT_FROM_EMAIL,
                    recipient_list=[customer_email],
                    fail_silently=True,
                    html_message=html_message
                )
            except Exception:
                pass
        
        # Return updated order data
        serializer = self.get_serializer(order)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='wholesale-fulfillment-edit', permission_classes=[permissions.IsAuthenticated])
    def wholesale_fulfillment_edit(self, request, order_number=None):
        """
        Allows Admin OR Staff with `can_edit_wholesale_order_details=True`
        to adjust wholesale order items (unit, quantity, box count, weight,
        total weight, sale price, total price, notes) and add/remove lines.
        Every single change is logged in OrderAuditLog with old -> new diffs.
        """
        from decimal import Decimal, ROUND_HALF_UP, InvalidOperation
        from django.db import transaction
        from products.models import Product

        user = request.user
        is_admin = bool(
            user.is_authenticated
            and user.__class__.__name__ != 'WholesaleUser'
            and (user.is_superuser or str(getattr(user, 'user_type', '')).upper() == 'ADMIN')
        )
        is_authorized_staff = False
        if not is_admin and user.is_authenticated and str(getattr(user, 'user_type', '')).upper() == 'STAFF':
            try:
                is_authorized_staff = bool(user.staff_profile.can_edit_wholesale_order_details)
            except Exception:
                is_authorized_staff = False

        if not (is_admin or is_authorized_staff):
            return Response(
                {'detail': 'You do not have permission to edit wholesale order fulfillment details.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        raw_items = request.data.get('items')
        reason = str(request.data.get('reason') or '').strip()
        if not isinstance(raw_items, list) or len(raw_items) == 0:
            return Response({'detail': 'Order must contain at least one item.'}, status=status.HTTP_400_BAD_REQUEST)

        def parse_dec(val, field_name, allow_none=True, min_val=None, quant='0.01'):
            if val is None or str(val).strip() == '':
                if allow_none:
                    return None
                raise serializers.ValidationError(f"{field_name} is required.")
            try:
                d = Decimal(str(val).strip())
            except (InvalidOperation, ValueError):
                raise serializers.ValidationError(f"Invalid number for {field_name}.")
            if min_val is not None and d < Decimal(str(min_val)):
                raise serializers.ValidationError(f"{field_name} cannot be less than {min_val}.")
            return d.quantize(Decimal(quant), rounding=ROUND_HALF_UP)

        def fmt_diff_val(v):
            if v is None or v == '':
                return '—'
            return str(v)

        actor_name = getattr(user, 'name', '') or getattr(user, 'email', '') or 'Admin'
        actor_email = getattr(user, 'email', '')
        actor_role = 'ADMIN' if is_admin else 'STAFF'
        ip_address = (
            request.META.get('HTTP_X_FORWARDED_FOR', '').split(',')[0].strip()
            or request.META.get('REMOTE_ADDR', '')
        )[:64]

        try:
            with transaction.atomic():
                order = Order.objects.select_for_update().filter(order_number=order_number).first()
                if not order:
                    return Response({'detail': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)

                # Staff cannot edit wholesale order details once status has moved past Pending
                if not is_admin and str(order.status or '').upper() != 'PENDING':
                    return Response(
                        {
                            'detail': (
                                f'Staff cannot edit wholesale order details when order status is {order.status}. '
                                'Editing by staff is only allowed while the order is Pending.'
                            )
                        },
                        status=status.HTTP_403_FORBIDDEN,
                    )

                existing_map = {
                    it.id: it
                    for it in order.items.select_related('product', 'leftover_pack').all()
                }
                seen_existing_ids = set()

                old_subtotal = Decimal(str(order.cart_subtotal or '0.00'))
                old_total = Decimal(str(order.total_amount or '0.00'))
                old_promo = Decimal(str(order.promo_discount or '0.00'))
                delivery_fee = max(Decimal('0.00'), old_total - max(Decimal('0.00'), old_subtotal - old_promo))

                new_subtotal = Decimal('0.00')
                audit_entries = []

                for raw in raw_items:
                    if not isinstance(raw, dict):
                        raise serializers.ValidationError("Invalid item payload.")

                    item_id = raw.get('id')
                    try:
                        qty = int(raw.get('quantity', 0))
                    except (TypeError, ValueError):
                        raise serializers.ValidationError("Quantity must be an integer.")
                    if qty < 1:
                        raise serializers.ValidationError("Quantity must be at least 1.")

                    unit_name = str(raw.get('unit_name') or '').strip()
                    box_count = parse_dec(raw.get('box_count'), 'Boxes', allow_none=True, min_val=0, quant='0.01')
                    weight = parse_dec(raw.get('weight'), 'Weight', allow_none=True, min_val=0, quant='0.001')
                    raw_total_weight = parse_dec(raw.get('total_weight'), 'Total Weight', allow_none=True, min_val=0, quant='0.001')
                    if raw_total_weight is not None:
                        total_weight = raw_total_weight
                    elif box_count is not None and weight is not None:
                        total_weight = (box_count * weight).quantize(Decimal('0.001'), rounding=ROUND_HALF_UP)
                    else:
                        total_weight = None

                    unit_price = parse_dec(raw.get('unit_price'), 'Sale Price', allow_none=False, min_val=0, quant='0.01')
                    line_total_override = parse_dec(raw.get('line_total_override'), 'Total Price', allow_none=True, min_val=0, quant='0.01')
                    effective_line_total = (
                        line_total_override
                        if line_total_override is not None
                        else (Decimal(qty) * unit_price).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                    )
                    fulfillment_notes = str(raw.get('fulfillment_notes') or '').strip()[:255]

                    if item_id and int(item_id) in existing_map:
                        it = existing_map[int(item_id)]
                        seen_existing_ids.add(it.id)
                        prod_name = it.product.name if it.product else (it.leftover_pack.name if it.leftover_pack else f"Item #{it.id}")

                        old_line_total = (
                            it.line_total_override
                            if it.line_total_override is not None
                            else (Decimal(it.quantity) * Decimal(str(it.unit_price))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                        )

                        diffs = []
                        def compare(field, label, old_v, new_v):
                            if fmt_diff_val(old_v) != fmt_diff_val(new_v):
                                diffs.append({'field': field, 'label': label, 'old': fmt_diff_val(old_v), 'new': fmt_diff_val(new_v)})

                        compare('unit_name', 'Unit', it.unit_name, unit_name)
                        compare('quantity', 'Quantity', it.quantity, qty)
                        compare('box_count', 'Boxes', it.box_count, box_count)
                        compare('weight', 'Weight (kg)', it.weight, weight)
                        compare('total_weight', 'Total Weight (kg)', it.total_weight, total_weight)
                        compare('unit_price', 'Sale Price (€)', Decimal(str(it.unit_price)).quantize(Decimal('0.01')), unit_price)
                        compare('line_total', 'Total Price (€)', old_line_total, effective_line_total)
                        compare('fulfillment_notes', 'Note', it.fulfillment_notes, fulfillment_notes)

                        if diffs:
                            it.unit_name = unit_name
                            it.quantity = qty
                            it.box_count = box_count
                            it.weight = weight
                            it.total_weight = total_weight
                            it.unit_price = unit_price
                            it.line_total_override = line_total_override
                            it.fulfillment_notes = fulfillment_notes
                            it.save(update_fields=[
                                'unit_name', 'quantity', 'box_count', 'weight', 'total_weight',
                                'unit_price', 'line_total_override', 'fulfillment_notes',
                            ])
                            audit_entries.append({
                                'action': OrderAuditLog.ActionType.WHOLESALE_FULFILLMENT_EDIT,
                                'order_item_id': it.id,
                                'product_name': prod_name,
                                'changes': diffs,
                                'summary': f"{prod_name}: " + '; '.join(f"{d['label']} {d['old']} → {d['new']}" for d in diffs),
                            })
                    else:
                        # Adding a new product row
                        product_id = raw.get('product')
                        if not product_id:
                            raise serializers.ValidationError("New item requires a product ID.")
                        prod = Product.objects.filter(id=product_id).first()
                        if not prod:
                            raise serializers.ValidationError(f"Product '{product_id}' not found.")

                        new_it = OrderItem.objects.create(
                            order=order,
                            product=prod,
                            quantity=qty,
                            unit_price=unit_price,
                            unit_name=unit_name or (prod.wholesale_unit or prod.unit or ''),
                            base_unit_name=prod.wholesale_unit or prod.unit or '',
                            box_count=box_count,
                            weight=weight,
                            total_weight=total_weight,
                            line_total_override=line_total_override,
                            fulfillment_notes=fulfillment_notes,
                        )
                        diffs = [
                            {'field': 'quantity', 'label': 'Quantity', 'old': '—', 'new': str(qty)},
                            {'field': 'unit_name', 'label': 'Unit', 'old': '—', 'new': fmt_diff_val(new_it.unit_name)},
                            {'field': 'unit_price', 'label': 'Sale Price (€)', 'old': '—', 'new': str(unit_price)},
                            {'field': 'line_total', 'label': 'Total Price (€)', 'old': '—', 'new': str(effective_line_total)},
                        ]
                        if box_count is not None:
                            diffs.append({'field': 'box_count', 'label': 'Boxes', 'old': '—', 'new': str(box_count)})
                        if total_weight is not None:
                            diffs.append({'field': 'total_weight', 'label': 'Total Weight (kg)', 'old': '—', 'new': str(total_weight)})
                        audit_entries.append({
                            'action': OrderAuditLog.ActionType.ITEM_ADDED,
                            'order_item_id': new_it.id,
                            'product_name': prod.name,
                            'changes': diffs,
                            'summary': f"Added {prod.name} ({qty} {new_it.unit_name}, €{effective_line_total})",
                        })

                    new_subtotal += effective_line_total

                # Handle removed items
                for old_id, old_it in existing_map.items():
                    if old_id not in seen_existing_ids:
                        prod_name = old_it.product.name if old_it.product else (old_it.leftover_pack.name if old_it.leftover_pack else f"Item #{old_id}")
                        old_lt = (
                            old_it.line_total_override
                            if old_it.line_total_override is not None
                            else (Decimal(old_it.quantity) * Decimal(str(old_it.unit_price))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                        )
                        audit_entries.append({
                            'action': OrderAuditLog.ActionType.ITEM_REMOVED,
                            'order_item_id': old_id,
                            'product_name': prod_name,
                            'changes': [
                                {'field': 'quantity', 'label': 'Quantity', 'old': str(old_it.quantity), 'new': 'Removed'},
                                {'field': 'line_total', 'label': 'Total Price (€)', 'old': str(old_lt), 'new': '0.00'},
                            ],
                            'summary': f"Removed {prod_name} ({old_it.quantity} {old_it.unit_name or ''}, €{old_lt})".strip(),
                        })
                        old_it.delete()

                # Recalculate order totals
                effective_promo = min(new_subtotal, old_promo)
                order.cart_subtotal = new_subtotal.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                order.promo_discount = effective_promo.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                new_total = max(Decimal('0.00'), new_subtotal - effective_promo + delivery_fee).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                order.total_amount = new_total
                order.save(update_fields=['cart_subtotal', 'promo_discount', 'total_amount'])

                if new_total != old_total:
                    audit_entries.append({
                        'action': OrderAuditLog.ActionType.WHOLESALE_FULFILLMENT_EDIT,
                        'order_item_id': None,
                        'product_name': 'ORDER TOTAL',
                        'changes': [
                            {'field': 'cart_subtotal', 'label': 'Subtotal (€)', 'old': str(old_subtotal.quantize(Decimal('0.01'))), 'new': str(order.cart_subtotal)},
                            {'field': 'total_amount', 'label': 'Grand Total (€)', 'old': str(old_total.quantize(Decimal('0.01'))), 'new': str(new_total)},
                        ],
                        'summary': f"Order total updated: €{old_total.quantize(Decimal('0.01'))} → €{new_total}",
                    })

                # Write immutable audit logs
                for entry in audit_entries:
                    OrderAuditLog.objects.create(
                        order=order,
                        order_number=order.order_number,
                        order_item_id=entry['order_item_id'],
                        product_name=entry['product_name'],
                        action=entry['action'],
                        actor=user,
                        actor_name=actor_name,
                        actor_email=actor_email,
                        actor_role=actor_role,
                        changes=entry['changes'],
                        summary=entry['summary'],
                        reason=reason,
                        ip_address=ip_address,
                    )

                if audit_entries:
                    OrderUpdate.objects.create(
                        order=order,
                        status=order.status,
                        notes=f"Wholesale fulfillment details updated by {actor_name} ({actor_role})." + (f" Reason: {reason}" if reason else ""),
                    )

        except serializers.ValidationError as e:
            detail = e.detail[0] if isinstance(e.detail, list) else e.detail
            return Response({'detail': str(detail)}, status=status.HTTP_400_BAD_REQUEST)

        order = Order.objects.select_related('user', 'wholesale_user', 'payment', 'fulfillment_store').prefetch_related(
            'items__product', 'items__leftover_pack', 'items__color', 'items__size', 'updates'
        ).get(pk=order.pk)
        return Response(OrderReadSerializer(order, context={'request': request}).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='edit-invoice', permission_classes=[permissions.IsAuthenticated])
    def edit_invoice(self, request, order_number=None):
        """
        Professional invoice editor endpoint for ANY order (Customer, Guest, Internal or
        External Wholesale) used directly on the Invoice Preview page.
        - Admin: can edit any order invoice anytime (any status).
        - Staff: allowed only while order is PENDING and with `can_update_orders` or
          `can_edit_wholesale_order_details` permission (status changes additionally
          require `can_change_order_status`).
        Every change is recorded in immutable OrderAuditLog + OrderUpdate timeline.
        """
        from decimal import Decimal, ROUND_HALF_UP, InvalidOperation
        from django.db import transaction
        from products.models import Product

        user = request.user
        is_admin = self._is_order_admin(user)
        user_type = str(getattr(user, 'user_type', '') or '').upper()
        staff_profile = None
        if not is_admin and user.is_authenticated and user_type == 'STAFF':
            try:
                staff_profile = user.staff_profile
            except Exception:
                staff_profile = None

        has_staff_perm = bool(
            staff_profile
            and (staff_profile.can_update_orders or staff_profile.can_edit_wholesale_order_details)
        )
        if not (is_admin or staff_profile):
            return Response(
                {'detail': 'You do not have permission to edit order invoices.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        data = request.data or {}
        raw_items = data.get('items')
        reason = str(data.get('reason') or '').strip()

        def parse_dec(val, field_name, allow_none=True, min_val=None, quant='0.01'):
            if val is None or str(val).strip() == '':
                if allow_none:
                    return None
                raise serializers.ValidationError(f"{field_name} is required.")
            try:
                d = Decimal(str(val).strip())
            except (InvalidOperation, ValueError):
                raise serializers.ValidationError(f"Invalid number for {field_name}.")
            if min_val is not None and d < Decimal(str(min_val)):
                raise serializers.ValidationError(f"{field_name} cannot be less than {min_val}.")
            return d.quantize(Decimal(quant), rounding=ROUND_HALF_UP)

        def fmt_diff_val(v):
            if v is None or v == '':
                return '—'
            return str(v)

        actor_name = getattr(user, 'name', '') or getattr(user, 'email', '') or 'Admin'
        actor_email = getattr(user, 'email', '')
        actor_role = 'ADMIN' if is_admin else 'STAFF'
        ip_address = (
            request.META.get('HTTP_X_FORWARDED_FOR', '').split(',')[0].strip()
            or request.META.get('REMOTE_ADDR', '')
        )[:64]

        valid_statuses = {c[0] for c in Order.OrderStatus.choices}
        valid_pay_statuses = {c[0] for c in Order.PaymentStatus.choices}

        try:
            with transaction.atomic():
                order = Order.objects.select_for_update().filter(order_number=order_number).first()
                if not order:
                    return Response({'detail': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)

                if not is_admin:
                    is_order_creator = bool(staff_profile and order.created_by_staff_id == staff_profile.id)
                    if not (has_staff_perm or is_order_creator):
                        return Response(
                            {'detail': 'You do not have permission to edit this order.'},
                            status=status.HTTP_403_FORBIDDEN,
                        )
                    if str(order.status or '').upper() != 'PENDING':
                        return Response(
                            {
                                'detail': (
                                    f'Staff cannot edit an order when order status is {order.status}. '
                                    'Editing by staff is only allowed while the order is Pending.'
                                )
                            },
                            status=status.HTTP_403_FORBIDDEN,
                        )

                audit_entries = []
                order_update_fields = []
                meta_diffs = []
                status_changed_diff = None

                # ── 1. Customer / Invoice Header / Payment Fields ─────────
                text_fields = [
                    ('customer_name', 'Customer Name', 100),
                    ('customer_email', 'Customer Email', 254),
                    ('customer_phone', 'Customer Phone', 50),
                    ('street_address', 'Street Address', 255),
                    ('city', 'City', 100),
                    ('postcode', 'Postcode', 20),
                    ('payment_method', 'Payment Method', 50),
                    ('tracking_number', 'Tracking No.', 100),
                    ('delivery_date', 'Delivery Date', 50),
                    ('delivery_slot_label', 'Delivery Slot', 100),
                ]
                for field, label, max_len in text_fields:
                    if field in data:
                        raw_val = '' if data.get(field) is None else str(data.get(field)).strip()[:max_len]
                        old_val = '' if getattr(order, field) is None else str(getattr(order, field)).strip()
                        if raw_val != old_val:
                            if field in ('customer_name', 'customer_email') and not raw_val:
                                raise serializers.ValidationError(f"{label} cannot be empty.")
                            setattr(order, field, raw_val if field != 'tracking_number' else (raw_val or None))
                            order_update_fields.append(field)
                            meta_diffs.append({
                                'field': field,
                                'label': label,
                                'old': fmt_diff_val(old_val),
                                'new': fmt_diff_val(raw_val),
                            })

                if 'payment_status' in data and data.get('payment_status') is not None:
                    new_ps = str(data.get('payment_status')).strip().upper()
                    if new_ps and new_ps not in valid_pay_statuses:
                        raise serializers.ValidationError(f"Invalid payment status: {new_ps}")
                    if new_ps and new_ps != str(order.payment_status or '').upper():
                        old_ps = order.payment_status
                        order.payment_status = new_ps
                        order_update_fields.append('payment_status')
                        meta_diffs.append({
                            'field': 'payment_status',
                            'label': 'Payment Status',
                            'old': fmt_diff_val(old_ps),
                            'new': fmt_diff_val(new_ps),
                        })

                if 'status' in data and data.get('status') is not None:
                    new_st = str(data.get('status')).strip().upper()
                    if new_st and new_st not in valid_statuses:
                        raise serializers.ValidationError(f"Invalid order status: {new_st}")
                    if new_st and new_st != str(order.status or '').upper():
                        if not is_admin and not (staff_profile and staff_profile.can_change_order_status):
                            return Response(
                                {'detail': 'You do not have permission to change order status.'},
                                status=status.HTTP_403_FORBIDDEN,
                            )
                        old_st = order.status
                        order.status = new_st
                        order_update_fields.append('status')
                        status_changed_diff = {
                            'field': 'status',
                            'label': 'Order Status',
                            'old': fmt_diff_val(old_st),
                            'new': fmt_diff_val(new_st),
                        }

                # ── 2. Totals & Existing Delivery Fee Baseline ────────────
                old_subtotal = Decimal(str(order.cart_subtotal or '0.00'))
                old_total = Decimal(str(order.total_amount or '0.00'))
                old_promo = Decimal(str(order.promo_discount or '0.00'))
                existing_shipping = max(Decimal('0.00'), old_total - max(Decimal('0.00'), old_subtotal - old_promo))

                new_subtotal = old_subtotal
                new_promo = old_promo
                new_shipping = existing_shipping

                if 'promo_discount' in data:
                    parsed_promo = parse_dec(data.get('promo_discount'), 'Discount', allow_none=True, min_val=0, quant='0.01')
                    new_promo = parsed_promo if parsed_promo is not None else Decimal('0.00')

                if 'shipping_cost' in data:
                    parsed_ship = parse_dec(data.get('shipping_cost'), 'Shipping', allow_none=True, min_val=0, quant='0.01')
                    new_shipping = parsed_ship if parsed_ship is not None else Decimal('0.00')

                # ── 3. Line Items (if provided) ───────────────────────────
                if raw_items is not None:
                    if not isinstance(raw_items, list) or len(raw_items) == 0:
                        raise serializers.ValidationError("Invoice must contain at least one item.")

                    existing_map = {
                        it.id: it
                        for it in order.items.select_related('product', 'leftover_pack').all()
                    }
                    seen_existing_ids = set()
                    new_subtotal = Decimal('0.00')

                    for raw in raw_items:
                        if not isinstance(raw, dict):
                            raise serializers.ValidationError("Invalid item payload.")

                        item_id = raw.get('id')
                        try:
                            qty = int(raw.get('quantity', 0))
                        except (TypeError, ValueError):
                            raise serializers.ValidationError("Quantity must be a whole number.")
                        if qty < 1:
                            raise serializers.ValidationError("Quantity must be at least 1.")

                        unit_name = str(raw.get('unit_name') or '').strip()[:120]
                        box_count = parse_dec(raw.get('box_count'), 'Boxes', allow_none=True, min_val=0, quant='0.01')
                        weight = parse_dec(raw.get('weight'), 'Weight', allow_none=True, min_val=0, quant='0.001')
                        raw_total_weight = parse_dec(raw.get('total_weight'), 'Total Weight', allow_none=True, min_val=0, quant='0.001')
                        if raw_total_weight is not None:
                            total_weight = raw_total_weight
                        elif box_count is not None and weight is not None:
                            total_weight = (box_count * weight).quantize(Decimal('0.001'), rounding=ROUND_HALF_UP)
                        else:
                            total_weight = None

                        unit_price = parse_dec(raw.get('unit_price'), 'Unit Price', allow_none=False, min_val=0, quant='0.01')
                        line_total_override = parse_dec(raw.get('line_total_override'), 'Line Total', allow_none=True, min_val=0, quant='0.01')
                        effective_line_total = (
                            line_total_override
                            if line_total_override is not None
                            else (Decimal(qty) * unit_price).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                        )
                        fulfillment_notes = str(raw.get('fulfillment_notes') or '').strip()[:255]

                        if item_id and str(item_id).isdigit() and int(item_id) in existing_map:
                            it = existing_map[int(item_id)]
                            seen_existing_ids.add(it.id)
                            prod_name = it.product.name if it.product else (it.leftover_pack.name if it.leftover_pack else f"Item #{it.id}")
                            old_lt = (
                                it.line_total_override
                                if it.line_total_override is not None
                                else (Decimal(it.quantity) * Decimal(str(it.unit_price))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                            )

                            diffs = []
                            def compare(field, label, old_v, new_v):
                                if fmt_diff_val(old_v) != fmt_diff_val(new_v):
                                    diffs.append({'field': field, 'label': label, 'old': fmt_diff_val(old_v), 'new': fmt_diff_val(new_v)})

                            compare('unit_name', 'Unit', it.unit_name, unit_name)
                            compare('quantity', 'Quantity', it.quantity, qty)
                            compare('box_count', 'Boxes', it.box_count, box_count)
                            compare('weight', 'Weight (kg)', it.weight, weight)
                            compare('total_weight', 'Total Weight (kg)', it.total_weight, total_weight)
                            compare('unit_price', 'Unit Price (€)', Decimal(str(it.unit_price)).quantize(Decimal('0.01')), unit_price)
                            compare('line_total', 'Line Total (€)', old_lt, effective_line_total)
                            compare('fulfillment_notes', 'Note', it.fulfillment_notes, fulfillment_notes)

                            if diffs:
                                it.unit_name = unit_name
                                it.quantity = qty
                                it.box_count = box_count
                                it.weight = weight
                                it.total_weight = total_weight
                                it.unit_price = unit_price
                                it.line_total_override = line_total_override
                                it.fulfillment_notes = fulfillment_notes
                                it.save(update_fields=[
                                    'unit_name', 'quantity', 'box_count', 'weight', 'total_weight',
                                    'unit_price', 'line_total_override', 'fulfillment_notes',
                                ])
                                audit_entries.append({
                                    'action': OrderAuditLog.ActionType.WHOLESALE_FULFILLMENT_EDIT,
                                    'order_item_id': it.id,
                                    'product_name': prod_name,
                                    'changes': diffs,
                                    'summary': f"Invoice item {prod_name}: " + '; '.join(f"{d['label']} {d['old']} → {d['new']}" for d in diffs),
                                })
                        else:
                            product_id = raw.get('product')
                            if not product_id:
                                raise serializers.ValidationError("New invoice item requires a product.")
                            prod = Product.objects.filter(id=product_id).first()
                            if not prod:
                                raise serializers.ValidationError(f"Product '{product_id}' not found.")

                            new_it = OrderItem.objects.create(
                                order=order,
                                product=prod,
                                quantity=qty,
                                unit_price=unit_price,
                                unit_name=unit_name or (prod.wholesale_unit or prod.unit or ''),
                                base_unit_name=prod.wholesale_unit or prod.unit or '',
                                box_count=box_count,
                                weight=weight,
                                total_weight=total_weight,
                                line_total_override=line_total_override,
                                fulfillment_notes=fulfillment_notes,
                            )
                            audit_entries.append({
                                'action': OrderAuditLog.ActionType.ITEM_ADDED,
                                'order_item_id': new_it.id,
                                'product_name': prod.name,
                                'changes': [
                                    {'field': 'quantity', 'label': 'Quantity', 'old': '—', 'new': str(qty)},
                                    {'field': 'unit_name', 'label': 'Unit', 'old': '—', 'new': fmt_diff_val(new_it.unit_name)},
                                    {'field': 'unit_price', 'label': 'Unit Price (€)', 'old': '—', 'new': str(unit_price)},
                                    {'field': 'line_total', 'label': 'Line Total (€)', 'old': '—', 'new': str(effective_line_total)},
                                ],
                                'summary': f"Added {prod.name} to invoice ({qty} {new_it.unit_name}, €{effective_line_total})",
                            })

                        new_subtotal += effective_line_total

                    for old_id, old_it in existing_map.items():
                        if old_id not in seen_existing_ids:
                            prod_name = old_it.product.name if old_it.product else (old_it.leftover_pack.name if old_it.leftover_pack else f"Item #{old_id}")
                            old_lt = (
                                old_it.line_total_override
                                if old_it.line_total_override is not None
                                else (Decimal(old_it.quantity) * Decimal(str(old_it.unit_price))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                            )
                            audit_entries.append({
                                'action': OrderAuditLog.ActionType.ITEM_REMOVED,
                                'order_item_id': old_id,
                                'product_name': prod_name,
                                'changes': [
                                    {'field': 'quantity', 'label': 'Quantity', 'old': str(old_it.quantity), 'new': 'Removed'},
                                    {'field': 'line_total', 'label': 'Line Total (€)', 'old': str(old_lt), 'new': '0.00'},
                                ],
                                'summary': f"Removed {prod_name} from invoice ({old_it.quantity} {old_it.unit_name or ''}, €{old_lt})".strip(),
                            })
                            old_it.delete()

                # ── 4. Recalculate & Persist Order Totals ─────────────────
                new_subtotal = new_subtotal.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                effective_promo = min(new_subtotal, new_promo).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                new_total = max(Decimal('0.00'), new_subtotal - effective_promo + new_shipping).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

                total_diffs = []
                if new_subtotal != old_subtotal.quantize(Decimal('0.01')):
                    order.cart_subtotal = new_subtotal
                    order_update_fields.append('cart_subtotal')
                    total_diffs.append({'field': 'cart_subtotal', 'label': 'Subtotal (€)', 'old': str(old_subtotal.quantize(Decimal('0.01'))), 'new': str(new_subtotal)})
                if effective_promo != old_promo.quantize(Decimal('0.01')):
                    order.promo_discount = effective_promo
                    order_update_fields.append('promo_discount')
                    total_diffs.append({'field': 'promo_discount', 'label': 'Discount (€)', 'old': str(old_promo.quantize(Decimal('0.01'))), 'new': str(effective_promo)})
                if new_shipping != existing_shipping.quantize(Decimal('0.01')):
                    total_diffs.append({'field': 'shipping_cost', 'label': 'Shipping (€)', 'old': str(existing_shipping.quantize(Decimal('0.01'))), 'new': str(new_shipping)})
                if new_total != old_total.quantize(Decimal('0.01')):
                    order.total_amount = new_total
                    order_update_fields.append('total_amount')
                    total_diffs.append({'field': 'total_amount', 'label': 'Grand Total (€)', 'old': str(old_total.quantize(Decimal('0.01'))), 'new': str(new_total)})

                if order_update_fields:
                    order.save(update_fields=list(dict.fromkeys(order_update_fields)))

                if meta_diffs:
                    audit_entries.append({
                        'action': OrderAuditLog.ActionType.WHOLESALE_FULFILLMENT_EDIT,
                        'order_item_id': None,
                        'product_name': 'INVOICE DETAILS',
                        'changes': meta_diffs,
                        'summary': 'Invoice details updated: ' + '; '.join(f"{d['label']} {d['old']} → {d['new']}" for d in meta_diffs),
                    })
                if status_changed_diff:
                    audit_entries.append({
                        'action': OrderAuditLog.ActionType.ORDER_STATUS_CHANGE,
                        'order_item_id': None,
                        'product_name': 'ORDER STATUS',
                        'changes': [status_changed_diff],
                        'summary': f"Order Status: {status_changed_diff['old']} → {status_changed_diff['new']} (via invoice edit)",
                    })
                if total_diffs:
                    audit_entries.append({
                        'action': OrderAuditLog.ActionType.WHOLESALE_FULFILLMENT_EDIT,
                        'order_item_id': None,
                        'product_name': 'INVOICE TOTAL',
                        'changes': total_diffs,
                        'summary': f"Invoice total updated: €{old_total.quantize(Decimal('0.01'))} → €{new_total}",
                    })

                for entry in audit_entries:
                    OrderAuditLog.objects.create(
                        order=order,
                        order_number=order.order_number,
                        order_item_id=entry['order_item_id'],
                        product_name=entry['product_name'],
                        action=entry['action'],
                        actor=user if user.__class__.__name__ != 'WholesaleUser' else None,
                        actor_name=actor_name,
                        actor_email=actor_email,
                        actor_role=actor_role,
                        changes=entry['changes'],
                        summary=entry['summary'],
                        reason=reason,
                        ip_address=ip_address,
                    )

                if audit_entries:
                    OrderUpdate.objects.create(
                        order=order,
                        status=order.status,
                        notes=f"Invoice edited by {actor_name} ({actor_role})." + (f" Reason: {reason}" if reason else ""),
                    )

        except serializers.ValidationError as e:
            detail = e.detail[0] if isinstance(e.detail, list) else e.detail
            return Response({'detail': str(detail)}, status=status.HTTP_400_BAD_REQUEST)

        order = Order.objects.select_related('user', 'wholesale_user', 'payment', 'fulfillment_store').prefetch_related(
            'items__product', 'items__leftover_pack', 'items__color', 'items__size', 'updates'
        ).get(pk=order.pk)
        return Response(OrderReadSerializer(order, context={'request': request}).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='edit-items', permission_classes=[permissions.IsAuthenticated])
    def edit_items(self, request, order_number=None):
        """
        Allows the order owner (Customer or WholesaleUser) to edit order items
        (increase/decrease quantity, remove items, add new products or sub-units)
        strictly while the order status is still PENDING (before admin sets PROCESSING).
        """
        import math
        from decimal import Decimal, ROUND_HALF_UP
        from django.db import transaction
        from products.models import Product, DisplayUnit, Color, Size
        from stores.models import LeftoverPack

        user = request.user
        is_wholesale_auth = user.__class__.__name__ == 'WholesaleUser'

        try:
            order = Order.objects.select_related('user', 'wholesale_user').prefetch_related(
                'items__product', 'items__leftover_pack'
            ).get(order_number=order_number)
        except Order.DoesNotExist:
            return Response({'detail': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)

        # Strict ownership check
        if is_wholesale_auth:
            if order.wholesale_user_id != user.id:
                return Response({'detail': 'You do not have permission to edit this order.'}, status=status.HTTP_403_FORBIDDEN)
        else:
            is_owner = order.user_id == user.id
            if not is_owner:
                return Response({'detail': 'You do not have permission to edit this order.'}, status=status.HTTP_403_FORBIDDEN)

        # Strict status lock: only PENDING orders can be edited
        if str(order.status or '').upper() != Order.OrderStatus.PENDING:
            return Response(
                {'detail': 'This order is already being processed and can no longer be edited.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_items = request.data.get('items')
        if not isinstance(raw_items, list) or len(raw_items) == 0:
            return Response(
                {'detail': 'An order must contain at least one item. To remove all items, cancel the order instead.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Determine order pricing/stock tier
        if order.wholesale_user_id:
            tier = str(getattr(order.wholesale_user, 'user_type', 'WHOLESALER') or 'WHOLESALER').upper()
        elif order.user_id:
            tier = str(getattr(order.user, 'user_type', 'CUSTOMER') or 'CUSTOMER').upper()
        else:
            tier = 'CUSTOMER'
        is_wholesale_tier = tier in ('WHOLESALER', 'RESTAURANT') or bool(order.wholesale_user_id)

        def get_stock_meta(prod):
            if tier == 'WHOLESALER':
                return bool(getattr(prod, 'is_unlimited_wholesale_stock', False)), 'wholesale_stock'
            if tier == 'RESTAURANT':
                return bool(getattr(prod, 'is_unlimited_restaurant_stock', False)), 'restaurant_stock'
            return bool(getattr(prod, 'is_unlimited_stock', False)), 'stock'

        def get_tier_base_price(prod):
            if tier == 'WHOLESALER':
                ws_disc = prod.wholesale_discount_price
                ws_price = prod.wholesale_price
                if ws_disc and ws_disc > Decimal('0.00') and (not ws_price or ws_price == Decimal('0.00') or ws_disc < ws_price):
                    return ws_disc
                if ws_price and ws_price > Decimal('0.00'):
                    return ws_price
            elif tier == 'RESTAURANT':
                res_disc = prod.restaurant_discount_price
                res_price = prod.restaurant_price
                if res_disc and res_disc > Decimal('0.00') and (not res_price or res_price == Decimal('0.00') or res_disc < res_price):
                    return res_disc
                if res_price and res_price > Decimal('0.00'):
                    return res_price
            if prod.discount_price and prod.discount_price < prod.price:
                return prod.discount_price
            return prod.price

        try:
            with transaction.atomic():
                # Re-lock order inside transaction to prevent race condition with admin status change
                order = Order.objects.select_for_update().get(pk=order.pk)
                if str(order.status or '').upper() != Order.OrderStatus.PENDING:
                    return Response(
                        {'detail': 'This order is already being processed and can no longer be edited.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                existing_items = list(order.items.select_related('product', 'leftover_pack').all())
                old_subtotal = Decimal(str(order.cart_subtotal or '0.00'))
                old_promo = Decimal(str(order.promo_discount or '0.00'))
                old_total = Decimal(str(order.total_amount or '0.00'))
                # Preserve original delivery fee component if any
                delivery_fee = max(Decimal('0.00'), old_total - max(Decimal('0.00'), old_subtotal - old_promo))

                # Snapshot existing prices so unchanged lines keep their originally agreed unit price
                locked_prices = {}
                for ei in existing_items:
                    if ei.product_id:
                        key = (str(ei.product_id), (ei.unit_name or '').strip().lower(), str(Decimal(str(ei.unit_factor or '1')).quantize(Decimal('0.0001'))))
                        locked_prices[key] = Decimal(str(ei.unit_price))

                # Restore stock for previous items first (locked atomically)
                product_cache = {}
                old_product_ids = {ei.product_id for ei in existing_items if ei.product_id}
                for prod in Product.objects.select_for_update().filter(id__in=old_product_ids):
                    product_cache[str(prod.id)] = prod

                for ei in existing_items:
                    if ei.product_id and str(ei.product_id) in product_cache:
                        prod = product_cache[str(ei.product_id)]
                        is_unlim, stock_field = get_stock_meta(prod)
                        if not is_unlim:
                            cur = getattr(prod, stock_field)
                            if cur is not None:
                                factor = Decimal(str(ei.unit_factor or '1'))
                                restore_qty = ei.quantity if factor == Decimal('1.0000') else max(1, math.ceil(Decimal(ei.quantity) * factor))
                                setattr(prod, stock_field, cur + restore_qty)

                # Validate & build new item rows
                prepared_items = []
                new_subtotal = Decimal('0.00')

                for raw in raw_items:
                    if not isinstance(raw, dict):
                        raise serializers.ValidationError("Invalid item format.")

                    try:
                        qty = int(raw.get('quantity', 0))
                    except (TypeError, ValueError):
                        raise serializers.ValidationError("Item quantity must be a valid integer.")
                    if qty < 1:
                        raise serializers.ValidationError("Each item quantity must be at least 1.")

                    leftover_pack_id = raw.get('leftover_pack')
                    product_id = raw.get('product')

                    if leftover_pack_id and not product_id:
                        pack = LeftoverPack.objects.filter(id=leftover_pack_id).first()
                        if not pack:
                            raise serializers.ValidationError(f"Leftover pack '{leftover_pack_id}' not found.")
                        unit_price = Decimal(str(pack.price))
                        new_subtotal += unit_price * qty
                        prepared_items.append({
                            'product': None,
                            'leftover_pack': pack,
                            'quantity': qty,
                            'unit_price': unit_price,
                            'unit_name': '',
                            'unit_factor': Decimal('1.0000'),
                            'base_unit_name': '',
                            'color': None,
                            'size': None,
                        })
                        continue

                    if not product_id:
                        raise serializers.ValidationError("Each item must specify a product.")

                    pid_str = str(product_id)
                    if pid_str not in product_cache:
                        prod = Product.objects.select_for_update().filter(id=product_id).first()
                        if not prod:
                            raise serializers.ValidationError(f"Product '{product_id}' not found.")
                        product_cache[pid_str] = prod
                    prod = product_cache[pid_str]

                    # Resolve DisplayUnit sub-unit safely for ALL tiers
                    resolved_unit_name = ''
                    resolved_unit_factor = Decimal('1.0000')
                    resolved_base_unit = ''
                    display_unit_id = raw.get('display_unit')
                    raw_unit_name = (raw.get('unit_name') or '').strip()

                    def _norm_u(val):
                        s = (val or '').strip().lower()
                        if s.startswith('per '):
                            s = s[4:].strip()
                        return s

                    raw_base = (
                        (prod.restaurant_unit if tier == 'RESTAURANT' else prod.wholesale_unit)
                        if is_wholesale_tier
                        else prod.unit
                    ) or prod.wholesale_unit or prod.unit or ''
                    resolved_base_unit = raw_base.strip()

                    du = None
                    if display_unit_id:
                        du = DisplayUnit.objects.select_related('parent_unit').filter(id=display_unit_id).first()
                    elif raw_unit_name:
                        from django.db.models import Q
                        du = DisplayUnit.objects.select_related('parent_unit').filter(
                            Q(abbreviation__iexact=raw_unit_name) | Q(name__iexact=raw_unit_name)
                        ).first()

                    if du is not None:
                        du_factor = Decimal(str(du.factor or '1')).quantize(Decimal('0.0001'))
                        base_candidates = {
                            _norm_u(prod.unit),
                            _norm_u(prod.wholesale_unit) if is_wholesale_tier else '',
                            _norm_u(prod.restaurant_unit) if tier == 'RESTAURANT' else '',
                            _norm_u(resolved_base_unit),
                        }
                        base_candidates.discard('')

                        du_abbr = _norm_u(du.abbreviation)
                        du_name = _norm_u(du.name)
                        du_matches_base = bool(base_candidates) and (
                            (du_abbr and du_abbr in base_candidates)
                            or (du_name and du_name in base_candidates)
                        )
                        du_parent_matches_base = False
                        if du.parent_unit_id and base_candidates:
                            p_abbr = _norm_u(du.parent_unit.abbreviation)
                            p_name = _norm_u(du.parent_unit.name)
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
                                f"Selected unit '{du.name}' is not valid for '{prod.name}'."
                            )
                    elif is_wholesale_tier or raw_unit_name:
                        resolved_unit_name = raw_unit_name or resolved_base_unit

                    # Stock check & deduction
                    is_unlim, stock_field = get_stock_meta(prod)
                    stock_to_deduct = (
                        qty if resolved_unit_factor == Decimal('1.0000')
                        else max(1, math.ceil(Decimal(qty) * resolved_unit_factor))
                    )
                    if not is_unlim:
                        available = getattr(prod, stock_field)
                        if available is not None and available < stock_to_deduct:
                            raise serializers.ValidationError(
                                f"Not enough stock for '{prod.name}'. Available: {available}, Required: {stock_to_deduct}."
                            )
                        if available is not None:
                            setattr(prod, stock_field, max(0, available - stock_to_deduct))

                    # Price calculation (reuse locked price for unchanged product+unit line, else compute from DB)
                    lock_key = (pid_str, resolved_unit_name.lower(), str(resolved_unit_factor.quantize(Decimal('0.0001'))))
                    if lock_key in locked_prices:
                        unit_price = locked_prices[lock_key]
                    else:
                        base_price = Decimal(str(get_tier_base_price(prod)))
                        unit_price = (base_price * resolved_unit_factor).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

                    new_subtotal += unit_price * qty

                    color_obj = Color.objects.filter(id=raw['color']).first() if raw.get('color') and str(raw['color']).isdigit() else None
                    size_obj = Size.objects.filter(id=raw['size']).first() if raw.get('size') and str(raw['size']).isdigit() else None

                    prepared_items.append({
                        'product': prod,
                        'leftover_pack': None,
                        'quantity': qty,
                        'unit_price': unit_price,
                        'unit_name': resolved_unit_name,
                        'unit_factor': resolved_unit_factor,
                        'base_unit_name': resolved_base_unit,
                        'color': color_obj,
                        'size': size_obj,
                    })

                # Persist updated product stocks
                for prod in product_cache.values():
                    _, stock_field = get_stock_meta(prod)
                    prod.save(update_fields=[stock_field])

                # Replace order items atomically
                order.items.all().delete()
                for pi in prepared_items:
                    OrderItem.objects.create(order=order, **pi)

                effective_promo = min(new_subtotal, old_promo)
                order.cart_subtotal = new_subtotal.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                order.promo_discount = effective_promo.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                order.total_amount = max(Decimal('0.00'), new_subtotal - effective_promo + delivery_fee).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                order.save(update_fields=['cart_subtotal', 'promo_discount', 'total_amount'])

                OrderUpdate.objects.create(
                    order=order,
                    status=order.status,
                    notes="Order items updated by customer before processing.",
                )

                # Record in immutable OrderAuditLog
                try:
                    ip = (request.META.get('HTTP_X_FORWARDED_FOR', '').split(',')[0].strip() or request.META.get('REMOTE_ADDR', ''))[:64]
                    OrderAuditLog.objects.create(
                        order=order,
                        order_number=order.order_number,
                        product_name='ORDER ITEMS',
                        action=OrderAuditLog.ActionType.CUSTOMER_ITEM_EDIT,
                        actor=None if is_wholesale_auth else user,
                        actor_name=(getattr(user, 'name', '') or getattr(user, 'contact_name', '') or order.customer_name or getattr(user, 'email', '')),
                        actor_email=getattr(user, 'email', '') or order.customer_email,
                        actor_role=tier,
                        changes=[
                            {'field': 'cart_subtotal', 'label': 'Subtotal (€)', 'old': str(old_subtotal.quantize(Decimal('0.01'))), 'new': str(order.cart_subtotal)},
                            {'field': 'total_amount', 'label': 'Total (€)', 'old': str(old_total.quantize(Decimal('0.01'))), 'new': str(order.total_amount)},
                            {'field': 'items_count', 'label': 'Items Count', 'old': str(len(existing_items)), 'new': str(len(prepared_items))},
                        ],
                        summary=f"Customer updated pending order: €{old_total.quantize(Decimal('0.01'))} → €{order.total_amount} ({len(prepared_items)} items)",
                        ip_address=ip,
                    )
                except Exception as e:
                    logger.error(f"Failed to write customer edit audit log: {e}")

                # Non-blocking admin alert
                try:
                    from accounts.notifications import send_admin_notification
                    send_admin_notification(
                        notification_type='admin_alert',
                        title='Order Updated by Customer',
                        message=f'Order #{order.order_number} was modified before processing. New Total: €{order.total_amount}',
                        metadata={'orderNumber': str(order.order_number), 'icon': 'edit'},
                    )
                except Exception as e:
                    logger.error(f"Failed to send order-edited admin notification: {e}")

        except serializers.ValidationError as e:
            detail = e.detail[0] if isinstance(e.detail, list) else e.detail
            return Response({'detail': str(detail)}, status=status.HTTP_400_BAD_REQUEST)

        # Re-fetch with relations for clean serialized response
        order = Order.objects.select_related('user', 'wholesale_user', 'payment', 'fulfillment_store').prefetch_related(
            'items__product', 'items__leftover_pack', 'items__color', 'items__size', 'updates'
        ).get(pk=order.pk)
        return Response(OrderReadSerializer(order, context={'request': request}).data, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='hide-orders')
    def hide_orders(self, request):
        """
        Allows a customer to soft-delete (hide) orders from their profile.
        Expects payload: { "order_ids": [1, 2, 3] } or { "order_numbers": ["ORD123", "ORD456"] }
        """
        order_ids = request.data.get('order_ids', [])
        order_numbers = request.data.get('order_numbers', [])
        
        if not order_ids and not order_numbers:
            return Response({'detail': 'No order_ids or order_numbers provided'}, status=status.HTTP_400_BAD_REQUEST)
        
        # Get the orders belonging to the user
        queryset = self.get_queryset()
        
        orders_to_hide = queryset.none()
        if order_ids:
            orders_to_hide = queryset.filter(id__in=order_ids)
        elif order_numbers:
            orders_to_hide = queryset.filter(order_number__in=order_numbers)
        
        count = orders_to_hide.update(is_hidden_from_customer=True)
        return Response({'success': True, 'hidden_count': count}, status=status.HTTP_200_OK)

    def _is_order_admin(self, user):
        return bool(
            user
            and user.is_authenticated
            and user.__class__.__name__ != 'WholesaleUser'
            and (user.is_superuser or str(getattr(user, 'user_type', '') or '').upper() == 'ADMIN')
        )

    def _log_order_trash_action(self, request, order, action_type, summary):
        try:
            user = request.user if request and request.user.is_authenticated else None
            user_type = str(getattr(user, 'user_type', '') or '').upper() if user else ''
            actor_name = (getattr(user, 'name', '') or getattr(user, 'email', '') or 'System') if user else 'System'
            actor_email = getattr(user, 'email', '') if user else ''
            actor_role = 'ADMIN' if self._is_order_admin(user) else (user_type or 'SYSTEM')
            ip = (request.META.get('HTTP_X_FORWARDED_FOR', '').split(',')[0].strip() or request.META.get('REMOTE_ADDR', ''))[:64]
            OrderAuditLog.objects.create(
                order=None if action_type == OrderAuditLog.ActionType.ORDER_PERMANENT_DELETE else order,
                order_number=order.order_number,
                action=action_type,
                actor=user if user and user.__class__.__name__ != 'WholesaleUser' else None,
                actor_name=actor_name,
                actor_email=actor_email,
                actor_role=actor_role,
                summary=summary,
                ip_address=ip,
            )
        except Exception as e:
            logger.error(f"Failed to record order trash audit log: {e}")

    def destroy(self, request, *args, **kwargs):
        """Soft-delete order -> move to Trash and audit."""
        order = self.get_object()
        order.is_deleted = True
        order.deleted_at = timezone.now()
        order.deleted_by = request.user if request.user.is_authenticated and request.user.__class__.__name__ != 'WholesaleUser' else None
        order.save(update_fields=['is_deleted', 'deleted_at', 'deleted_by'])
        self._log_order_trash_action(
            request,
            order,
            OrderAuditLog.ActionType.ORDER_DELETED,
            f"Moved order {order.order_number} ({order.customer_name or 'Guest'}) to trash",
        )
        return Response({'detail': f'Order {order.order_number} moved to trash.'}, status=status.HTTP_200_OK)

    @action(detail=False, methods=['get'], url_path='trash')
    def trash(self, request):
        """List soft-deleted orders in Trash."""
        user = request.user
        is_admin = self._is_order_admin(user)
        is_staff = bool(user.is_authenticated and str(getattr(user, 'user_type', '') or '').upper() == 'STAFF')
        if not is_admin:
            if not is_staff:
                return Response({'detail': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
            profile = getattr(user, 'staff_profile', None)
            if not profile or not profile.can_delete_orders:
                return Response({'detail': 'You do not have permission to view order trash.'}, status=status.HTTP_403_FORBIDDEN)

        qs = Order.objects.filter(is_deleted=True).select_related(
            'user', 'wholesale_user', 'shipping_address', 'shipping_method', 'payment', 'deleted_by'
        ).prefetch_related(
            'items__product', 'items__product__additional_images', 'items__color', 'items__size', 'updates'
        ).order_by('-deleted_at')

        if not is_admin:
            staff_store = getattr(user.staff_profile, 'store', None)
            if staff_store:
                qs = qs.filter(items__product__stores=staff_store).distinct()
            else:
                qs = qs.none()

        search = (request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(order_number__icontains=search)
                | Q(customer_name__icontains=search)
                | Q(customer_email__icontains=search)
            )
        serializer = OrderReadSerializer(qs, many=True, context={'request': request})
        return Response(serializer.data)

    @action(detail=False, methods=['get'], url_path='trash-count')
    def trash_count(self, request):
        user = request.user
        if not self._is_order_admin(user):
            is_staff = bool(user.is_authenticated and str(getattr(user, 'user_type', '') or '').upper() == 'STAFF')
            if not (is_staff and getattr(getattr(user, 'staff_profile', None), 'can_delete_orders', False)):
                return Response({'count': 0})
        return Response({'count': Order.objects.filter(is_deleted=True).count()})

    @action(detail=True, methods=['post'], url_path='restore')
    def restore(self, request, order_number=None):
        """Restore a soft-deleted order from Trash."""
        user = request.user
        if not self._is_order_admin(user):
            is_staff = bool(user.is_authenticated and str(getattr(user, 'user_type', '') or '').upper() == 'STAFF')
            if not (is_staff and getattr(getattr(user, 'staff_profile', None), 'can_delete_orders', False)):
                return Response({'detail': 'You do not have permission to restore orders.'}, status=status.HTTP_403_FORBIDDEN)

        order = Order.objects.filter(order_number=order_number, is_deleted=True).first()
        if not order:
            return Response({'detail': 'Trashed order not found.'}, status=status.HTTP_404_NOT_FOUND)
        order.is_deleted = False
        order.deleted_at = None
        order.deleted_by = None
        order.save(update_fields=['is_deleted', 'deleted_at', 'deleted_by'])
        self._log_order_trash_action(
            request,
            order,
            OrderAuditLog.ActionType.ORDER_RESTORED,
            f"Restored order {order.order_number} from trash",
        )
        return Response(OrderReadSerializer(order, context={'request': request}).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['delete'], url_path='permanent-delete')
    def permanent_delete(self, request, order_number=None):
        """Permanently delete a trashed order (Admin only)."""
        if not self._is_order_admin(request.user):
            return Response({'detail': 'Only admins can permanently delete orders.'}, status=status.HTTP_403_FORBIDDEN)
        order = Order.objects.filter(order_number=order_number, is_deleted=True).first()
        if not order:
            return Response({'detail': 'Trashed order not found.'}, status=status.HTTP_404_NOT_FOUND)
        order_num = order.order_number
        self._log_order_trash_action(
            request,
            order,
            OrderAuditLog.ActionType.ORDER_PERMANENT_DELETE,
            f"Permanently deleted order {order_num} ({order.customer_name or 'Guest'})",
        )
        order.delete()
        return Response({'detail': f'Order {order_num} permanently deleted.'}, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='empty-trash')
    def empty_trash(self, request):
        """Permanently delete all orders in Trash (Admin only)."""
        if not self._is_order_admin(request.user):
            return Response({'detail': 'Only admins can empty order trash.'}, status=status.HTTP_403_FORBIDDEN)
        trashed = list(Order.objects.filter(is_deleted=True))
        for order in trashed:
            self._log_order_trash_action(
                request,
                order,
                OrderAuditLog.ActionType.ORDER_PERMANENT_DELETE,
                f"Permanently deleted order {order.order_number} via Empty Trash",
            )
        count = len(trashed)
        Order.objects.filter(is_deleted=True).delete()
        return Response({'detail': f'{count} order(s) permanently deleted.', 'deleted_count': count}, status=status.HTTP_200_OK)

    def _switch_pending_order_to_processing_on_print(self, request, order):
        """Helper: transition a single PENDING order to PROCESSING with full audit trail & timeline update."""
        from accounts.notifications import send_order_status_notification

        old_status = str(order.status or '').upper()
        if old_status != Order.OrderStatus.PENDING:
            return False

        user = request.user
        is_admin = self._is_order_admin(user)
        user_type = str(getattr(user, 'user_type', '') or '').upper()
        actor_name = getattr(user, 'name', '') or getattr(user, 'email', '') or 'Admin'
        actor_email = getattr(user, 'email', '')
        actor_role = 'ADMIN' if is_admin else (user_type or 'STAFF')
        ip = (
            request.META.get('HTTP_X_FORWARDED_FOR', '').split(',')[0].strip()
            or request.META.get('REMOTE_ADDR', '')
        )[:64]

        order.status = Order.OrderStatus.PROCESSING
        order.save(update_fields=['status'])

        try:
            OrderAuditLog.objects.create(
                order=order,
                order_number=order.order_number,
                action=OrderAuditLog.ActionType.ORDER_STATUS_CHANGE,
                actor=user if user.__class__.__name__ != 'WholesaleUser' else None,
                actor_name=actor_name,
                actor_email=actor_email,
                actor_role=actor_role,
                changes=[{
                    'field': 'status',
                    'label': 'Order Status',
                    'old': old_status,
                    'new': Order.OrderStatus.PROCESSING,
                }],
                summary=f"Order Status: {old_status} → {Order.OrderStatus.PROCESSING} (auto-switched on invoice print)",
                reason="Invoice printed",
                ip_address=ip,
            )
            OrderUpdate.objects.create(
                order=order,
                status=Order.OrderStatus.PROCESSING,
                notes=f"Invoice printed by {actor_name} ({actor_role}) — status auto-switched from {old_status} to {Order.OrderStatus.PROCESSING}.",
            )
        except Exception as e:
            logger.error(f"Failed to record print audit log for {order.order_number}: {e}")

        try:
            send_order_status_notification(order)
        except Exception as e:
            logger.error(f"Failed to send print status notification for {order.order_number}: {e}")

        return True

    @action(detail=True, methods=['post'], url_path='mark-printed', permission_classes=[permissions.IsAuthenticated])
    def mark_printed(self, request, order_number=None):
        """
        When Admin (or Staff with can_change_order_status) prints an order invoice:
        - If status is PENDING, auto-switch status to PROCESSING.
        - Disables Customer & Staff order modification immediately (Admin can still edit anytime with audit).
        - Records immutable OrderAuditLog + OrderUpdate timeline entry.
        """
        user = request.user
        is_admin = self._is_order_admin(user)
        is_auth_staff = False
        if not is_admin and str(getattr(user, 'user_type', '') or '').upper() == 'STAFF':
            try:
                is_auth_staff = bool(user.staff_profile.can_change_order_status)
            except Exception:
                is_auth_staff = False

        if not (is_admin or is_auth_staff):
            return Response(
                {'detail': 'You do not have permission to mark orders as printed/processing.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            order = (
                Order.objects.select_for_update()
                .filter(order_number=order_number, is_deleted=False)
                .first()
            )
            if not order:
                return Response({'detail': 'Order not found.'}, status=status.HTTP_404_NOT_FOUND)
            changed = self._switch_pending_order_to_processing_on_print(request, order)

        order = Order.objects.select_related(
            'user', 'wholesale_user', 'shipping_address', 'shipping_method', 'payment', 'deleted_by'
        ).prefetch_related(
            'items__product', 'items__product__additional_images', 'items__color', 'items__size', 'updates'
        ).get(pk=order.pk)

        return Response(
            {
                'status_changed': changed,
                'status': order.status,
                'order': OrderReadSerializer(order, context={'request': request}).data,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=['post'], url_path='mark-printed-bulk', permission_classes=[permissions.IsAuthenticated])
    def mark_printed_bulk(self, request):
        """Auto-switch all PENDING orders in a daily consolidated print batch to PROCESSING with audit logs."""
        user = request.user
        is_admin = self._is_order_admin(user)
        is_auth_staff = False
        if not is_admin and str(getattr(user, 'user_type', '') or '').upper() == 'STAFF':
            try:
                is_auth_staff = bool(user.staff_profile.can_change_order_status)
            except Exception:
                is_auth_staff = False

        if not (is_admin or is_auth_staff):
            return Response({'detail': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)

        order_numbers = request.data.get('order_numbers') or []
        if not isinstance(order_numbers, list) or not order_numbers:
            return Response({'changed_count': 0, 'changed_orders': []}, status=status.HTTP_200_OK)

        changed_orders = []
        with transaction.atomic():
            orders = list(
                Order.objects.select_for_update()
                .filter(order_number__in=order_numbers, is_deleted=False, status=Order.OrderStatus.PENDING)
            )
            for order in orders:
                if self._switch_pending_order_to_processing_on_print(request, order):
                    changed_orders.append(order.order_number)

        return Response(
            {'changed_count': len(changed_orders), 'changed_orders': changed_orders},
            status=status.HTTP_200_OK,
        )

    def perform_update(self, serializer):
        from accounts.notifications import send_order_status_notification
        
        # Capture the old fields from the existing instance
        order = serializer.instance
        old_status = order.status
        old_payment = order.payment_status
        old_tracking = order.tracking_number or ''
        old_store = order.fulfillment_store
        old_store_id = order.fulfillment_store_id

        # Granular permission enforcement for Staff before saving any changes
        user = self.request.user if self.request and self.request.user.is_authenticated else None
        user_type = str(getattr(user, 'user_type', '') or '').upper() if user else ''
        if user_type == 'STAFF':
            try:
                profile = user.staff_profile
            except Exception:
                raise PermissionDenied("Staff profile not found.")
            validated = serializer.validated_data
            if 'status' in validated and str(validated['status'] or '').upper() != str(old_status or '').upper():
                if not profile.can_change_order_status:
                    raise PermissionDenied("You do not have permission to change order status.")
            other_changed = (
                ('payment_status' in validated and str(validated['payment_status'] or '').upper() != str(old_payment or '').upper())
                or ('tracking_number' in validated and (validated['tracking_number'] or '') != old_tracking)
                or ('fulfillment_store' in validated and getattr(validated['fulfillment_store'], 'id', None) != old_store_id)
            )
            if other_changed and not profile.can_update_orders:
                raise PermissionDenied("You do not have permission to update payment status, tracking number, or fulfillment store.")

        # Save the updated instance
        updated_instance = serializer.save()
        
        new_status = updated_instance.status
        new_store = updated_instance.fulfillment_store
        
        # Deduct stock if order is confirmed/delivered and wasn't before
        if new_status in ['DELIVERED', 'CONFIRMED'] and old_status not in ['DELIVERED', 'CONFIRMED']:
            if new_store:
                for item in updated_instance.items.all():
                    if item.product:
                        from products.models import ProductStoreStock
                        store_stock = ProductStoreStock.objects.filter(product=item.product, store=new_store).first()
                        if store_stock and store_stock.stock > 0:
                            store_stock.stock = max(0, store_stock.stock - item.quantity)
                            store_stock.save(update_fields=['stock'])
                    elif item.leftover_pack:
                        pack = item.leftover_pack
                        if pack.stock is not None and pack.stock > 0:
                            pack.stock = max(0, pack.stock - item.quantity)
                            pack.save(update_fields=['stock'])

        # Record immutable audit log for status/payment/tracking/store changes
        try:
            changes = []
            if new_status != old_status:
                changes.append({'field': 'status', 'label': 'Order Status', 'old': old_status, 'new': new_status})
            if updated_instance.payment_status != old_payment:
                changes.append({'field': 'payment_status', 'label': 'Payment Status', 'old': old_payment, 'new': updated_instance.payment_status})
            if (updated_instance.tracking_number or '') != old_tracking:
                changes.append({'field': 'tracking_number', 'label': 'Tracking #', 'old': old_tracking or '—', 'new': updated_instance.tracking_number or '—'})
            if updated_instance.fulfillment_store_id != old_store_id:
                changes.append({'field': 'fulfillment_store', 'label': 'Fulfillment Store', 'old': str(old_store_id or '—'), 'new': str(updated_instance.fulfillment_store_id or '—')})
            if changes:
                actor_name = (getattr(user, 'name', '') or getattr(user, 'email', '') or 'System') if user else 'System'
                actor_email = getattr(user, 'email', '') if user else ''
                actor_role = (
                    'ADMIN'
                    if user and (getattr(user, 'is_superuser', False) or user_type == 'ADMIN')
                    else (user_type if user_type else 'SYSTEM')
                )
                ip = (self.request.META.get('HTTP_X_FORWARDED_FOR', '').split(',')[0].strip() or self.request.META.get('REMOTE_ADDR', '')) if self.request else ''
                summary = '; '.join(f"{c['label']}: {c['old']} → {c['new']}" for c in changes)
                OrderAuditLog.objects.create(
                    order=updated_instance,
                    order_number=updated_instance.order_number,
                    action=OrderAuditLog.ActionType.ORDER_STATUS_CHANGE,
                    actor=user if user and user.__class__.__name__ != 'WholesaleUser' else None,
                    actor_name=actor_name,
                    actor_email=actor_email,
                    actor_role=actor_role,
                    changes=changes,
                    summary=summary,
                    ip_address=ip[:64],
                )
                if new_status != old_status:
                    OrderUpdate.objects.create(
                        order=updated_instance,
                        status=new_status,
                        notes=f"Status changed from {old_status} to {new_status} by {actor_name} ({actor_role}).",
                    )
        except Exception as e:
            logger.error(f"Failed to record status change audit log: {e}")

        # Send instant notification via SSE if order status changed
        if new_status != old_status:
            send_order_status_notification(updated_instance)

    def create(self, request, *args, **kwargs):
        """
        Create a new order with payment information.
        Accepts nested order payload and creates Order, OrderItem(s) and OrderPayment in atomic transaction.
        Supports both authenticated users and anonymous guest orders.
        """
        try:
            with transaction.atomic():
                serializer = self.get_serializer(data=request.data, context={'request': request})
                
                if not serializer.is_valid():
                    logger.warning(f"Order validation failed: {serializer.errors}")
                    return Response({
                        'success': False,
                        'detail': 'Order validation failed',
                        'errors': serializer.errors
                    }, status=status.HTTP_400_BAD_REQUEST)
                
                # Create the order with atomic transaction
                order = serializer.save()
                
                # Track which staff member created this order
                user = request.user
                if user and user.is_authenticated and getattr(user, 'user_type', '') == 'STAFF':
                    try:
                        from staff.models import StaffProfile
                        staff_profile = StaffProfile.objects.get(user=user)
                        order.created_by_staff = staff_profile
                        order.save(update_fields=['created_by_staff'])
                    except Exception:
                        pass
                
                logger.info(f"Order created successfully: {order.order_number}")

                # 1. Notify Admins about the new order (Handled by serializer)
                # 2. Check if any product went out of stock (Handled by serializer)
                
                # Return success response with order details
                return Response({
                    'success': True,
                    'order_id': order.id,
                    'order_number': order.order_number
                }, status=status.HTTP_201_CREATED)
                
        except serializers.ValidationError as e:
            # Handle validation errors
            logger.exception(f"Order validation error: {str(e)}")
            return Response({
                'success': False,
                'detail': 'Order validation failed',
                'errors': e.detail if hasattr(e, 'detail') else str(e)
            }, status=status.HTTP_400_BAD_REQUEST)
            
        except Exception as e:
            # Handle unexpected errors
            import traceback
            error_traceback = traceback.format_exc()
            logger.exception(f"Order creation failed: {str(e)}")
            print(f"❌ Order creation failed: {str(e)}")
            print(f"❌ Full traceback:\n{error_traceback}")
            
            return Response({
                'success': False,
                'detail': f'Order creation failed: {str(e)}',
                'error_type': type(e).__name__,
                'errors': None
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=False, methods=['post'], url_path='submit', permission_classes=[permissions.AllowAny])
    def submit_order(self, request):
        """
        POST /api/orders/submit/
        Frontend থেকে order create করার dedicated endpoint।
        """
        try:
            with transaction.atomic():
                serializer = OrderCreateSerializer(
                    data=request.data,
                    context={'request': request}
                )

                if not serializer.is_valid():
                    logger.warning(f"Order validation failed: {serializer.errors}")
                    return Response({
                        'success': False,
                        'detail': 'Order validation failed',
                        'errors': serializer.errors
                    }, status=status.HTTP_400_BAD_REQUEST)

                order = serializer.save()

                logger.info(f"Order created: {order.order_number}")

                # ── Notify admins about new order ────────────────────────
                # (Handled by OrderCreateSerializer.create)

                return Response({
                    'success':      True,
                    'order_number': order.order_number,
                    'order_id':     order.id,
                }, status=status.HTTP_201_CREATED)

        except serializers.ValidationError as e:
            return Response({
                'success': False,
                'detail':  'Order validation failed',
                'errors':  e.detail if hasattr(e, 'detail') else str(e)
            }, status=status.HTTP_400_BAD_REQUEST)

        except Exception as e:
            logger.exception(f"Order creation failed: {str(e)}")
            return Response({
                'success': False,
                'detail':  f'Order creation failed: {str(e)}',
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


            
    @action(detail=False, methods=['post'], url_path='confirm-payment', permission_classes=[permissions.AllowAny])
    def confirm_payment(self, request):
        """
        Confirm payment for an order and update payment status.
        POST /api/orders/confirm-payment/
        Body: {
            "transaction_number": "01234567890",
            "transaction_id": "TXN123456",
            "comment": "Payment completed",
            "total_amount": 150.00,
            "subtotal": 120.00,
            "shipping_cost": 30.00,
            "shipping_method_id": 1,
            "shipping_method_name": "Door to Door",
            "discount_amount": 0,
            "coupon_code": null,
            "items": [...]
        }
        """
        try:
            # Handle payment data from frontend nested structure
            payment_data = request.data.get('payment', {})
            transaction_number = payment_data.get('sender_number') or request.data.get('transaction_number')
            transaction_id = payment_data.get('transaction_id') or request.data.get('transaction_id')
            comment = request.data.get('comment', '')
            
            # Handle total_amount calculation from frontend data
            total_amount = request.data.get('total_amount') or request.data.get('frontend_total')
            subtotal = request.data.get('subtotal') or request.data.get('frontend_subtotal')
            
            shipping_cost = request.data.get('shipping_cost', 0)
            shipping_method_id = request.data.get('shipping_method_id') or request.data.get('shipping_method')
            shipping_method_name = request.data.get('shipping_method_name')
            discount_amount = request.data.get('discount_amount', 0)
            coupon_code = request.data.get('coupon_code')
            items = request.data.get('items', [])

            # Validate required fields
            if not transaction_number or not transaction_id:
                return Response({
                    'success': False,
                    'message': 'Transaction number and transaction ID are required.'
                }, status=status.HTTP_400_BAD_REQUEST)

            if not total_amount:
                # If total_amount is not provided, calculate it from subtotal and shipping_cost
                if subtotal:
                    total_amount = float(subtotal) + float(shipping_cost) - float(discount_amount)
                else:
                    return Response({
                        'success': False,
                        'message': 'Total amount or subtotal is required.'
                    }, status=status.HTTP_400_BAD_REQUEST)

            # Detect wholesale user / token early so Address (FK to users.User) never receives a WholesaleUser
            is_wholesale_token = False
            if hasattr(request, 'auth') and getattr(request.auth, 'get', None):
                is_wholesale_token = request.auth.get('is_wholesale') == True
            is_wholesale_user = is_wholesale_token or (
                request.user.is_authenticated and request.user.__class__.__name__ == 'WholesaleUser'
            )
            regular_user = request.user if (request.user.is_authenticated and not is_wholesale_user) else None

            # Get or create user address
            shipping_address = None
            shipping_address_data = request.data.get('shipping_address')
            
            if regular_user:
                # For regular authenticated users, try to get their default address first
                from users.models import Address
                shipping_address = Address.objects.filter(user=regular_user, is_default=True).first()
            
            # If no shipping address found and we have shipping address data, create a new address
            if not shipping_address and shipping_address_data:
                from users.models import Address
                # Create a new address record (for regular, wholesale, and guest users)
                address_fields = {
                    'user': regular_user,  # None for guest or wholesale users
                    'address_line_1': shipping_address_data.get('street_address') or shipping_address_data.get('address_line_1', ''),
                    'city': shipping_address_data.get('city', ''),
                    'state': shipping_address_data.get('state', ''),
                    'postal_code': shipping_address_data.get('zip_code') or shipping_address_data.get('postal_code', ''),
                    'country': shipping_address_data.get('country', 'Bangladesh'),
                    'is_default': bool(regular_user)  # Don't set as default for guest/wholesale users
                }
                
                # Validate required address fields
                required_fields = ['address_line_1', 'city', 'state', 'postal_code']
                missing_fields = [field for field in required_fields if not address_fields.get(field)]
                
                if missing_fields:
                    return Response({
                        'success': False,
                        'message': f'Missing required address fields: {", ".join(missing_fields)}',
                        'errors': {field: ['This field is required.'] for field in missing_fields}
                    }, status=status.HTTP_400_BAD_REQUEST)
                
                try:
                    shipping_address = Address.objects.create(**address_fields)
                    print(f"✅ Created address for {'user' if request.user.is_authenticated else 'guest'}: {shipping_address}")
                except Exception as e:
                    print(f"❌ Failed to create address: {e}")
                    return Response({
                        'success': False,
                        'message': f'Failed to create shipping address: {str(e)}'
                    }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            
            # Ensure we have a shipping address
            if not shipping_address:
                return Response({
                    'success': False,
                    'message': 'Shipping address is required. Please provide complete shipping address information.',
                    'errors': {'shipping_address': ['Shipping address data is required.']}
                }, status=status.HTTP_400_BAD_REQUEST)

            # Get shipping method
            shipping_method = None
            if shipping_method_id:
                try:
                    # Handle special case of 'free' shipping
                    if shipping_method_id == 'free':
                        # For free shipping, we'll handle it separately (no specific shipping method needed)
                        shipping_method = None
                        shipping_cost = 0  # Override shipping cost to 0 for free shipping
                    else:
                        # Convert to int for numeric IDs
                        numeric_id = int(shipping_method_id)
                        shipping_method = ShippingMethod.objects.get(id=numeric_id, is_active=True)
                except (ShippingMethod.DoesNotExist, ValueError, TypeError):
                    # ValueError/TypeError for invalid numeric conversion
                    pass
            
            # If no shipping method found and not free shipping, get the first active one as default.
            # When the store uses DeliveryOption/store-level fees without legacy ShippingMethod rows,
            # safely allow shipping_method=None (Order.shipping_method is nullable).
            if not shipping_method and shipping_method_id != 'free':
                shipping_method = ShippingMethod.objects.filter(is_active=True).first()

            # Generate tracking number
            import datetime
            import random
            tracking_number = f"TRK-{datetime.datetime.now().strftime('%Y%m%d')}-{random.randint(10000, 99999)}"

            # Attach regular user or wholesale user appropriately
            order_user = regular_user
            wholesale_user_obj = request.user if is_wholesale_user else None

            default_name = ''
            default_email = ''
            default_phone = ''
            if is_wholesale_user and request.user.is_authenticated:
                default_name = getattr(request.user, 'contact_name', '') or getattr(request.user, 'business_name', '')
                default_email = getattr(request.user, 'email', '')
                default_phone = getattr(request.user, 'phone', '')
            elif regular_user:
                default_name = getattr(regular_user, 'name', '')
                default_email = getattr(regular_user, 'email', '')

            # Detect if this order is being created by a Staff member (manual order -> start as PENDING)
            is_staff_user = bool(
                request.user
                and request.user.is_authenticated
                and str(getattr(request.user, 'user_type', '') or '').upper() == 'STAFF'
            )

            # Create order data
            order_data = {
                'user': order_user,
                'wholesale_user': wholesale_user_obj,
                'total_amount': total_amount,
                'cart_subtotal': subtotal,
                'status': Order.OrderStatus.PENDING if is_staff_user else Order.OrderStatus.PROCESSING,
                'payment_status': Order.PaymentStatus.PENDING if is_staff_user else Order.PaymentStatus.PAID,
                'shipping_address': shipping_address,
                'shipping_method': shipping_method,
                'tracking_number': tracking_number,
                'customer_name': request.data.get('customer_name') or default_name,
                'customer_email': request.data.get('customer_email') or default_email,
                'customer_phone': request.data.get('customer_phone') or default_phone,
            }

            if is_staff_user:
                from staff.models import StaffProfile
                staff_profile = StaffProfile.objects.filter(user=request.user).first()
                if staff_profile:
                    order_data['created_by_staff'] = staff_profile

            # Create the order
            order = Order(**order_data)
            
            # Prepare cart items for order ID generation
            cart_items_for_id = []
            if items:
                for item in items:
                    product_name = ""
                    if 'product_name' in item:
                        product_name = item['product_name']
                    elif 'product' in item or 'product_id' in item:
                        # Try to get product name from database
                        try:
                            product_id = item.get('product') or item.get('product_id')
                            product = Product.objects.get(id=product_id)
                            product_name = product.name
                        except Product.DoesNotExist:
                            pass
                    
                    cart_items_for_id.append({
                        'product_name': product_name,
                        'quantity': item.get('quantity', 1)
                    })
            
            # Set cart items for order ID generation
            order._cart_items = cart_items_for_id
            order.save()

            # Create order items (with tier-aware DisplayUnit sub-unit pricing)
            from decimal import Decimal, ROUND_HALF_UP
            resolved_any_display_unit = False
            computed_items_subtotal = Decimal('0.00')
            ws_user_type = (
                str(getattr(request.user, 'user_type', '') or '').upper()
                if (is_wholesale_user and request.user.is_authenticated)
                else ''
            )

            for item in items:
                try:
                    # Try to find the product by ID first (frontend sends 'product' field)
                    product = None
                    if 'product' in item:
                        product = Product.objects.get(id=item['product'])
                    elif 'product_id' in item:
                        product = Product.objects.get(id=item['product_id'])
                    elif 'product_name' in item:
                        # Try to find by name (this is a fallback)
                        product = Product.objects.filter(name__icontains=item['product_name']).first()
                    
                    if product:
                        from products.models import Size, DisplayUnit

                        unit_name = str(item.get('unit_name') or item.get('size') or '').strip()
                        unit_factor = Decimal('1.0000')
                        base_unit_name = str(item.get('base_unit_name') or product.unit or '').strip()
                        display_unit_id = item.get('display_unit')
                        unit_price = Decimal(str(item.get('unit_price', item.get('price', product.price)) or '0'))

                        if display_unit_id:
                            du = DisplayUnit.objects.filter(id=display_unit_id).first()
                            if du is not None:
                                resolved_any_display_unit = True
                                unit_factor = Decimal(str(du.factor or '1')).quantize(Decimal('0.0001'))
                                unit_name = (du.abbreviation or du.name or unit_name).strip()

                                # Pick correct tier base price (External WS / Internal WS / Retail)
                                if is_wholesale_user and ws_user_type in ('RESTAURANT', 'EXTERNAL_WHOLESALE'):
                                    if product.restaurant_discount_price and product.restaurant_discount_price > 0 and (not product.restaurant_price or product.restaurant_discount_price < product.restaurant_price):
                                        base_price = product.restaurant_discount_price
                                    elif product.restaurant_price and product.restaurant_price > 0:
                                        base_price = product.restaurant_price
                                    elif product.wholesale_discount_price and product.wholesale_discount_price > 0 and (not product.wholesale_price or product.wholesale_discount_price < product.wholesale_price):
                                        base_price = product.wholesale_discount_price
                                    elif product.wholesale_price and product.wholesale_price > 0:
                                        base_price = product.wholesale_price
                                    else:
                                        base_price = product.discount_price if (product.discount_price and product.discount_price < product.price) else product.price
                                elif is_wholesale_user:
                                    if product.wholesale_discount_price and product.wholesale_discount_price > 0 and (not product.wholesale_price or product.wholesale_discount_price < product.wholesale_price):
                                        base_price = product.wholesale_discount_price
                                    elif product.wholesale_price and product.wholesale_price > 0:
                                        base_price = product.wholesale_price
                                    else:
                                        base_price = product.discount_price if (product.discount_price and product.discount_price < product.price) else product.price
                                else:
                                    base_price = product.discount_price if (product.discount_price and product.discount_price < product.price) else product.price

                                unit_price = (Decimal(str(base_price)) * unit_factor).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

                        qty_int = max(1, int(item.get('quantity', 1) or 1))
                        # Map size string to Size object
                        size_name = unit_name or item.get('size')
                        size_obj = None
                        if size_name:
                            size_obj, _ = Size.objects.get_or_create(name=size_name)

                        OrderItem.objects.create(
                            order=order,
                            product=product,
                            quantity=qty_int,
                            unit_price=unit_price,
                            unit_name=unit_name,
                            unit_factor=unit_factor,
                            base_unit_name=base_unit_name,
                            size=size_obj
                        )
                        computed_items_subtotal += (Decimal(qty_int) * Decimal(str(unit_price))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                except Exception as e:
                    # If product not found, continue with other items
                    continue

            # Keep order subtotal & total strictly synced with server-verified sub-unit line totals
            if resolved_any_display_unit and computed_items_subtotal > Decimal('0.00'):
                ship_dec = Decimal(str(shipping_cost or '0')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                disc_dec = Decimal(str(discount_amount or '0')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                order.cart_subtotal = computed_items_subtotal
                order.promo_discount = min(computed_items_subtotal, disc_dec)
                order.total_amount = max(Decimal('0.00'), computed_items_subtotal - order.promo_discount + ship_dec).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                order.save(update_fields=['cart_subtotal', 'promo_discount', 'total_amount'])

            # Create payment record
            payment_method_from_frontend = str(payment_data.get('payment_method') or 'card').lower()
            if order.payment_method != payment_method_from_frontend:
                order.payment_method = payment_method_from_frontend
                order.save(update_fields=['payment_method'])
            payment_record_data = {
                'order': order,
                'sender_number': transaction_number,
                'transaction_id': transaction_id,
                'payment_method': payment_method_from_frontend,
            }
            
            payment = OrderPayment.objects.create(**payment_record_data)

            # Create order update for order creation / payment confirmation
            if is_staff_user:
                staff_label = getattr(request.user, 'name', '') or getattr(request.user, 'email', '') or 'Staff'
                OrderUpdate.objects.create(
                    order=order,
                    status=Order.OrderStatus.PENDING,
                    notes=f"Manual order created by staff ({staff_label}) — Pending confirmation. {comment if comment else ''}".strip()
                )
            else:
                OrderUpdate.objects.create(
                    order=order,
                    status=Order.OrderStatus.PROCESSING,
                    notes=f"Payment confirmed. Transaction ID: {transaction_id}. {comment if comment else ''}"
                )

            # ── Send Notifications ────────────────────────────────────────
            from accounts.notifications import send_admin_notification
            
            try:
                send_admin_notification(
                    notification_type='admin_alert',
                    title='New Order Placed (Pending) 🛍️' if is_staff_user else 'New Order Placed (Paid) 🛍️',
                    message=(
                        f'Staff order #{order.order_number} is pending confirmation. Total: €{order.total_amount}'
                        if is_staff_user
                        else f'Order #{order.order_number} has been paid and confirmed. Total: €{order.total_amount}'
                    ),
                    metadata={'orderNumber': str(order.order_number), 'icon': 'shopping_bag'}
                )
            except Exception as e:
                pass
            
            # NOTE: confirm_payment does not decrease stock currently, but we can check if it's already out of stock
            for item in items:
                try:
                    product = None
                    if 'product' in item:
                        product = Product.objects.get(id=item['product'])
                    elif 'product_id' in item:
                        product = Product.objects.get(id=item['product_id'])
                    
                    if product and product.stock is not None and product.stock <= 0:
                        send_admin_notification(
                            notification_type='out_of_stock',
                            title='Product Out of Stock ⚠️',
                            message=f'Product "{product.name}" is out of stock (Order #{order.order_number}).',
                            metadata={'productId': str(product.id), 'productName': product.name, 'icon': 'warning'}
                        )
                except Exception:
                    pass

            # Prepare response data
            response_data = {
                'success': True,
                'message': 'Payment confirmed successfully',
                'order_id': order.id,
                'order_number': str(order.order_number),
                'tracking_number': order.tracking_number,
                'payment_status': order.payment_status,
                'order_status': order.status,
                'total_amount': str(order.total_amount)
            }

            return Response(response_data, status=status.HTTP_201_CREATED)

        except Exception as e:
            import traceback
            traceback.print_exc()
            return Response({
                'success': False,
                'message': f'Payment confirmation failed: {str(e)}',
                'error': str(e)
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

class ShippingTierViewSet(viewsets.ModelViewSet):
    """
    Admin CRUD for ShippingTiers.
    """
    queryset = ShippingTier.objects.all().select_related('shipping_method').order_by('shipping_method', 'priority', 'min_quantity', 'min_weight')
    permission_classes = [ReadOnlyOrIsAdmin]
    pagination_class = StandardResultsSetPagination
    filter_backends = [DjangoFilterBackend, SearchFilter]

    def get_serializer_class(self):
        if self.request.method in ('POST', 'PUT', 'PATCH'):
            return ShippingTierWriteSerializer
        return ShippingTierSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        method_id = self.request.query_params.get('shipping_method')
        if method_id:
            qs = qs.filter(shipping_method_id=method_id)
        pricing_type = self.request.query_params.get('pricing_type')
        if pricing_type:
            qs = qs.filter(pricing_type=pricing_type)
        return qs


class ShippingMethodViewSet(viewsets.ModelViewSet):
    """
    API endpoint for shipping methods — read-only for public, full CRUD for admin.
    Enhanced with advanced shipping logic for weight, quantity constraints, and tiers.
    """
    queryset = ShippingMethod.objects.all().prefetch_related(
        'shipping_tiers',
        'shipping_categories'
    )
    permission_classes = [ReadOnlyOrIsAdmin]
    pagination_class = StandardResultsSetPagination
    filter_backends = [DjangoFilterBackend, SearchFilter]
    search_fields = ['name', 'description']

    def get_queryset(self):
        qs = super().get_queryset()
        # Public endpoint only shows active methods
        if not (self.request.user and self.request.user.is_authenticated
                and hasattr(self.request.user, 'user_type')
                and self.request.user.user_type in ['ADMIN', 'STAFF']):
            qs = qs.filter(is_active=True)
        return qs

    def get_serializer_class(self):
        if self.request.method in ('POST', 'PUT', 'PATCH'):
            return ShippingMethodWriteSerializer
        return ShippingMethodSerializer
    
    @action(detail=True, methods=['get'], url_path='price-for-cart')
    def price_for_cart(self, request, pk=None):
        """
        Get shipping price for cart items (supports both quantity and weight-based pricing)
        GET /api/shipping-methods/{id}/price-for-cart/?quantity=5&weight=2.5&pricing_type=weight
        """
        shipping_method = self.get_object()
        quantity = request.query_params.get('quantity', 1)
        weight = request.query_params.get('weight', 0)
        pricing_type = request.query_params.get('pricing_type', None)  # None means use method preference
        
        try:
            quantity = int(quantity)
            if quantity < 0:
                quantity = 1
        except (ValueError, TypeError):
            quantity = 1
            
        try:
            weight = float(weight)
            if weight < 0:
                weight = 0
        except (ValueError, TypeError):
            weight = 0
        
        # Check constraints
        constraints_met = True
        constraint_errors = []
        
        if shipping_method.max_quantity and quantity > shipping_method.max_quantity:
            constraints_met = False
            constraint_errors.append(f'Quantity {quantity} exceeds maximum {shipping_method.max_quantity}')
            
        if shipping_method.max_weight and weight > float(shipping_method.max_weight):
            constraints_met = False
            constraint_errors.append(f'Weight {weight}kg exceeds maximum {shipping_method.max_weight}kg')
        
        # Calculate price using the new method
        if constraints_met:
            price = shipping_method.get_price_for_cart(
                quantity=quantity, 
                weight=weight, 
                pricing_type=pricing_type
            )
            # Determine which pricing method was actually used
            actual_pricing_type = pricing_type or shipping_method.preferred_pricing_type
        else:
            price = None
            actual_pricing_type = None
        
        # Get tier information based on pricing type
        quantity_tiers = list(shipping_method.shipping_tiers.filter(
            pricing_type='quantity'
        ).values('min_quantity', 'price'))
        
        weight_tiers = list(shipping_method.shipping_tiers.filter(
            pricing_type='weight'
        ).values('min_weight', 'price'))
        
        return Response({
            'shipping_method': shipping_method.name,
            'quantity': quantity,
            'weight': weight,
            'pricing_type_used': actual_pricing_type,
            'preferred_pricing_type': shipping_method.preferred_pricing_type,
            'price': str(price) if price else None,
            'base_price': str(shipping_method.price),
            'constraints_met': constraints_met,
            'constraint_errors': constraint_errors,
            'has_quantity_tiers': len(quantity_tiers) > 0,
            'has_weight_tiers': len(weight_tiers) > 0,
            'max_quantity': shipping_method.max_quantity,
            'max_weight': str(shipping_method.max_weight) if shipping_method.max_weight else None,
            'quantity_tiers': quantity_tiers,
            'weight_tiers': weight_tiers,
        })
    
    @action(detail=False, methods=['get'], url_path='for-cart')
    def methods_for_cart(self, request):
        """
        Get applicable shipping methods for a cart
        GET /api/shipping-methods/for-cart/?quantity=10&weight=5.0&category_ids=1,2
        """
        quantity = request.query_params.get('quantity', 1)
        weight = request.query_params.get('weight', 0)
        category_ids = request.query_params.get('category_ids', '')
        
        try:
            quantity = int(quantity)
        except (ValueError, TypeError):
            quantity = 1
            
        try:
            weight = float(weight)
        except (ValueError, TypeError):
            weight = 0
        
        # Parse category IDs
        if category_ids:
            try:
                category_ids = [int(cid.strip()) for cid in category_ids.split(',') if cid.strip()]
            except (ValueError, TypeError):
                category_ids = []
        else:
            category_ids = []
        
        # Get applicable methods
        if category_ids:
            # Similar resilient intersection logic as in analyze_cart_shipping
            categories = Category.objects.prefetch_related('allowed_shipping_methods').filter(id__in=category_ids)
            all_active_ids = set(ShippingMethod.objects.filter(is_active=True).values_list('id', flat=True))
            method_sets = []
            wildcard_present = False
            for category in categories:
                ids = set(category.allowed_shipping_methods.filter(is_active=True).values_list('id', flat=True))
                if not ids:
                    wildcard_present = True
                else:
                    method_sets.append(ids)

            if not method_sets:
                applicable_methods = ShippingMethod.objects.filter(is_active=True).prefetch_related('shipping_tiers')
            else:
                common_ids = set.intersection(*method_sets) if method_sets else set()
                if wildcard_present:
                    candidate_ids = common_ids if common_ids else set.union(*method_sets)
                else:
                    candidate_ids = common_ids

                if candidate_ids:
                    applicable_methods = ShippingMethod.objects.filter(id__in=candidate_ids, is_active=True).prefetch_related('shipping_tiers')
                else:
                    # No overlap -> mark split shipping downstream; provide union or all active as fallback
                    union_ids = set.union(*method_sets) if method_sets else set()
                    if not union_ids:
                        union_ids = all_active_ids
                    applicable_methods = ShippingMethod.objects.filter(id__in=union_ids, is_active=True).prefetch_related('shipping_tiers')
        else:
            applicable_methods = ShippingMethod.objects.filter(is_active=True).prefetch_related('shipping_tiers')
        
        # Filter by constraints and calculate prices
        valid_methods = []
        for method in applicable_methods:
            # Check constraints
            if method.max_quantity and quantity > method.max_quantity:
                continue
            if method.max_weight and weight > float(method.max_weight):
                continue
            
            # Calculate price
            price = method.get_price_for_quantity(quantity)
            
            valid_methods.append({
                'id': method.id,
                'name': method.name,
                'description': method.description,
                'base_price': str(method.price),
                'calculated_price': str(price),
                'delivery_estimated_time': method.delivery_estimated_time,
                'max_weight': str(method.max_weight) if method.max_weight else None,
                'max_quantity': method.max_quantity,
                'tier_applied': price != method.price,
                'tier_pricing': [
                    {'min_quantity': tier.min_quantity, 'price': str(tier.price)}
                    for tier in method.shipping_tiers.all()
                ]
            })
        
        return Response({
            'quantity': quantity,
            'weight': weight,
            'category_ids': category_ids,
            'available_methods': valid_methods,
            'methods_count': len(valid_methods),
            'requires_split_shipping': len(valid_methods) == 0 and len(category_ids) > 1
        }, status=status.HTTP_200_OK)

class OrderPaymentViewSet(viewsets.ModelViewSet):
    """
    API endpoint that allows order payments to be created and viewed.
    """
    serializer_class = OrderPaymentSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        """
        This view should return payment information for orders
        belonging to the currently authenticated user.
        """
        return OrderPayment.objects.filter(order__user=self.request.user)

class ShippingMethodListAPIView(generics.ListAPIView):
    """
    Public API endpoint that returns all available shipping methods.
    No authentication required.
    """
    serializer_class = ShippingMethodSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        qs = ShippingMethod.objects.filter(is_active=True)
        is_wholesale_context = False
        if hasattr(self.request, 'auth') and getattr(self.request.auth, 'get', None):
            is_wholesale_context = self.request.auth.get('is_wholesale') == True
        if not is_wholesale_context:
            qs = qs.filter(is_wholesale_only=False)
        return qs

class CouponViewSet(viewsets.ModelViewSet):
    serializer_class   = CouponSerializer
    def get_permissions(self):
        if self.action == "validate_coupon":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]
    pagination_class   = StandardResultsSetPagination
    filter_backends    = [DjangoFilterBackend, SearchFilter]
    search_fields      = ['code', 'type']

    def get_queryset(self):
        user = self.request.user
        is_admin = (
            user.is_staff or
            user.is_superuser or
            getattr(user, 'user_type', '') in ['ADMIN', 'STAFF', 'SELLER']
        )
        if user.is_authenticated and is_admin:
            return Coupon.objects.all().order_by('-created_at')
        return Coupon.objects.filter(active=True)

    def create(self, request, *args, **kwargs):
        user = request.user
        is_admin = (
            user.is_staff or
            user.is_superuser or
            getattr(user, 'user_type', '') in ['ADMIN', 'SELLER']
        )
        if not is_admin:
            return Response({'detail': 'Forbidden'}, status=403)
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        user = request.user
        is_admin = (
            user.is_staff or
            user.is_superuser or
            getattr(user, 'user_type', '') in ['ADMIN', 'SELLER']
        )
        if not is_admin:
            return Response({'detail': 'Forbidden'}, status=403)
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        user = request.user
        is_admin = (
            user.is_staff or
            user.is_superuser or
            getattr(user, 'user_type', '') in ['ADMIN', 'SELLER']
        )
        if not is_admin:
            return Response({'detail': 'Forbidden'}, status=403)
        return super().destroy(request, *args, **kwargs)
    
    @action(detail=False, methods=['post'], url_path='validate')
    def validate_coupon(self, request):
        """
        Validate a coupon against cart items.
        Accepts both old format (coupon_code + cart_items) and
        new frontend format (code + product_ids + cart_total + quantities + items).
        POST /api/orders/coupons/validate/
        """
        data = request.data

        coupon_code = (data.get('coupon_code') or data.get('code') or '').strip()
        cart_total  = data.get('cart_total')
        user_id     = data.get('user_id')

        # Build cart_items list with optional unit price for accurate per-item qualifying subtotal
        if isinstance(data.get('cart_items'), list):
            cart_items = data['cart_items']
        elif isinstance(data.get('items'), list):
            cart_items = [
                {
                    'product': str(item.get('product') or item.get('id') or ''),
                    'quantity': int(item.get('quantity') or item.get('qty') or 1),
                    'price': float(item.get('price') or 0),
                }
                for item in data['items']
            ]
        else:
            product_ids = data.get('product_ids', [])
            quantities  = data.get('quantities', {})
            cart_items  = [
                {'product': str(pid), 'quantity': int(quantities.get(str(pid), 1) or 1)}
                for pid in product_ids
            ]

        if not coupon_code:
            return Response({'valid': False, 'message': 'Coupon code is required.'}, status=status.HTTP_400_BAD_REQUEST)

        # Resolve authenticated user (supports regular User & WholesaleUser via Bearer token, or explicit user_id)
        user = request.user if (request.user and request.user.is_authenticated) else None
        if user is None and user_id:
            try:
                from django.contrib.auth import get_user_model
                User = get_user_model()
                user = User.objects.get(id=user_id)
            except Exception:
                return Response({'valid': False, 'message': 'User not found.'}, status=status.HTTP_400_BAD_REQUEST)

        # Fetch coupon (case-insensitive)
        try:
            coupon = Coupon.objects.prefetch_related('applicable_products').get(
                code__iexact=coupon_code
            )
        except Coupon.DoesNotExist:
            return Response({'valid': False, 'message': 'Invalid promo code.'}, status=status.HTTP_200_OK)

        # Validate
        cart_total_val = float(cart_total) if cart_total is not None else None
        is_valid, message = coupon.is_valid_for_cart(cart_items, user=user, cart_total=cart_total_val)

        if not is_valid:
            return Response({'valid': False, 'message': message}, status=status.HTTP_200_OK)

        # Build applicable_product_ids list (empty = all products)
        applicable_qs = coupon.applicable_products.all()
        if applicable_qs.exists():
            applicable_product_ids = [str(i) for i in applicable_qs.values_list('id', flat=True)]
        else:
            applicable_product_ids = []

        # Calculate qualifying subtotal & discount
        has_restriction = len(applicable_product_ids) > 0
        qualifying_items = [
            item for item in cart_items
            if not has_restriction or str(item.get('product', '')) in applicable_product_ids
        ]

        if has_restriction and qualifying_items and all('price' in item for item in qualifying_items):
            qualifying_subtotal = sum(float(item.get('price', 0)) * int(item.get('quantity', 0)) for item in qualifying_items)
        else:
            qualifying_subtotal = cart_total_val or 0.0

        if coupon.type == Coupon.CouponType.SHIPPING_DISCOUNT:
            discount_amount = float(coupon.discount_amount) if coupon.discount_type == 'FLAT' else 0.0
        elif coupon.discount_type == 'FLAT':
            raw_flat = float(coupon.discount_amount) if qualifying_items else 0.0
            discount_amount = min(qualifying_subtotal, raw_flat) if qualifying_subtotal > 0 else raw_flat
        else:
            discount_amount = qualifying_subtotal * float(coupon.discount_percent) / 100.0

        discount_amount = round(max(0.0, discount_amount), 2)

        return Response({
            'valid':                  True,
            'message':                message,
            'coupon_type':            coupon.type,
            'discount_percent':       float(coupon.discount_percent),
            'discount_amount':        discount_amount,
            'flat_discount_amount':   float(coupon.discount_amount) if coupon.discount_type == 'FLAT' else 0.0,
            'discount_type':          coupon.discount_type,   # 'PERCENT' | 'FLAT'
            'min_quantity_required':  coupon.min_quantity_required,
            'min_cart_total':         float(coupon.min_cart_total) if coupon.min_cart_total else 0.0,
            'applicable_product_ids': applicable_product_ids,
            'coupon':                 CouponSerializer(coupon).data,
        }, status=status.HTTP_200_OK)
    
    @action(detail=True, methods=['post'], url_path='calculate-discount')
    def calculate_discount(self, request, pk=None):
        """
        Calculate discount amount for a specific coupon
        POST /api/coupons/{id}/calculate-discount/
        Body: {
            "cart_total": 100.00,
            "shipping_cost": 10.00,
            "cart_items": [...]
        }
        """
        coupon = self.get_object()
        
        cart_total = request.data.get('cart_total', 0)
        shipping_cost = request.data.get('shipping_cost', 0)
        cart_items = request.data.get('cart_items', [])
        
        # Validate the coupon first
        is_valid, message = coupon.is_valid_for_cart(cart_items)
        if not is_valid:
            return Response({
                'valid': False,
                'message': message,
                'discount': None
            }, status=status.HTTP_400_BAD_REQUEST)
        
        # Calculate discount
        discount = coupon.calculate_discount(cart_total, shipping_cost)
        
        return Response({
            'valid': True,
            'message': 'Discount calculated successfully.',
            'discount': discount,
            'coupon': CouponSerializer(coupon).data
        }, status=status.HTTP_200_OK)

# Payment Accounts API View
class PaymentAccountsAPIView(generics.RetrieveAPIView):
    """
    Public API endpoint that returns admin payment accounts for frontend display.
    GET /api/payment/accounts/
    
    Returns payment account information that frontend can show to users
    during checkout (e.g., bKash number, Nagad number).
    """
    permission_classes = [permissions.AllowAny]
    
    def get(self, request, *args, **kwargs):
        """Return admin payment accounts"""
        
        # Static admin payment accounts (you can move this to settings or database)
        payment_accounts = [
            {
                "method": "bkash",
                "number": "01700000000",
                "label": "Send to bKash"
            },
            {
                "method": "nagad", 
                "number": "01800000000",
                "label": "Send to Nagad"
            },
            {
                "method": "card",
                "number": "CARD_GATEWAY",
                "label": "Credit/Debit Card"
            }
        ]
        
        return Response({
            "accounts": payment_accounts
        }, status=status.HTTP_200_OK)

class ShippingCategoryViewSet(viewsets.ModelViewSet):
    """
    API endpoint for managing shipping categories (now mapped to Category model).
    """
    queryset = Category.objects.all().prefetch_related('allowed_shipping_methods')
    permission_classes = [ReadOnlyOrIsAdmin]
    pagination_class = StandardResultsSetPagination
    filter_backends = [DjangoFilterBackend, SearchFilter]
    search_fields = ['name', 'description']

    def get_serializer_class(self):
        if self.request.method in ('POST', 'PUT', 'PATCH'):
            return ShippingCategoryWriteSerializer
        return ShippingCategorySerializer

class FreeShippingRuleViewSet(viewsets.ModelViewSet):
    serializer_class   = FreeShippingRuleSerializer
    permission_classes = [permissions.IsAuthenticated]  # ← change
    pagination_class   = StandardResultsSetPagination

    def _is_admin(self, user):
        return (
            user.is_staff or
            user.is_superuser or
            getattr(user, 'user_type', '') in ['ADMIN', 'SELLER']
        )

    def get_serializer_class(self):
        if self.request.method in ('POST', 'PUT', 'PATCH'):
            return FreeShippingRuleWriteSerializer
        return FreeShippingRuleSerializer

    def get_queryset(self):
        if self.request.user.is_authenticated and self._is_admin(self.request.user):
            return FreeShippingRule.objects.all()
        return FreeShippingRule.objects.filter(active=True)

    def create(self, request, *args, **kwargs):
        if not self._is_admin(request.user):
            return Response({'detail': 'Forbidden'}, status=403)
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        if not self._is_admin(request.user):
            return Response({'detail': 'Forbidden'}, status=403)
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        if not self._is_admin(request.user):
            return Response({'detail': 'Forbidden'}, status=403)
        return super().destroy(request, *args, **kwargs)
    
    @action(detail=False, methods=['get'], url_path='check-eligibility')
    def check_eligibility(self, request):
        """
        Check if an order amount qualifies for free shipping
        GET /api/free-shipping-rules/check-eligibility/?amount=100&category_id=1
        """
        amount = request.query_params.get('amount', 0)
        category_id = request.query_params.get('category_id')
        
        try:
            amount = float(amount)
        except (ValueError, TypeError):
            return Response({
                'error': 'Invalid amount parameter'
            }, status=status.HTTP_400_BAD_REQUEST)
        
        # Get shipping category if provided
        shipping_category = None
        if category_id:
            try:
                shipping_category = Category.objects.get(id=category_id)
            except Category.DoesNotExist:
                return Response({
                    'error': 'Shipping category not found'
                }, status=status.HTTP_404_NOT_FOUND)
        
        # Find applicable rules
        applicable_rules = FreeShippingRule.objects.filter(
            active=True,
            threshold_amount__lte=amount
        )
        
        # Filter by category if specified
        qualifying_rule = None
        for rule in applicable_rules:
            if shipping_category is None or rule.applies_to_category(shipping_category):
                qualifying_rule = rule
                break
        
        return Response({
            'qualifies_for_free_shipping': qualifying_rule is not None,
            'qualifying_rule': FreeShippingRuleSerializer(qualifying_rule).data if qualifying_rule else None,
            'amount': amount,
            'shipping_category': ShippingCategorySerializer(shipping_category).data if shipping_category else None
        }, status=status.HTTP_200_OK)

@api_view(['POST'])
@permission_classes([permissions.AllowAny])
def enhanced_checkout_calculation(request):
    """
    Enhanced checkout calculation with advanced shipping logic
    Calculates total cost, shipping options, free shipping eligibility, and coupon discounts
    
    POST /api/enhanced-checkout-calculation/
    Body: {
        "cart_items": [
            {"product_id": "uuid", "quantity": 2},
            ...
        ],
        "coupon_code": "SAVE20" (optional),
        "selected_shipping_method_id": 1 (optional),
        "user_id": 123 (optional, for user-specific coupons)
    }
    """
    try:
        cart_items = request.data.get('cart_items', [])
        coupon_code = request.data.get('coupon_code')
        selected_shipping_method_id = request.data.get('selected_shipping_method_id')
        user_id = request.data.get('user_id')
        
        if not cart_items:
            return Response({
                'error': 'cart_items is required'
            }, status=status.HTTP_400_BAD_REQUEST)
        
        # Use the cart shipping analysis we created earlier
        from django.test import RequestFactory
        factory = RequestFactory()
        analysis_request = factory.post('/api/analyze-cart-shipping/', {
            'cart_items': cart_items
        }, content_type='application/json')
        analysis_request.data = {'cart_items': cart_items}
        
        # Get shipping analysis
        analysis_response = analyze_cart_shipping(analysis_request)
        if analysis_response.status_code != 200:
            return analysis_response
        
        analysis_data = analysis_response.data
        cart_analysis = analysis_data['cart_analysis']
        shipping_analysis = analysis_data['shipping_analysis']
        
        cart_subtotal = Decimal(cart_analysis['subtotal'])
        total_quantity = cart_analysis['total_quantity']
        available_methods = shipping_analysis['available_methods']
        
        # Initialize totals
        shipping_cost = Decimal('0')
        discount_amount = Decimal('0')
        final_total = cart_subtotal
        
        # Handle selected shipping method
        selected_shipping = None
        if selected_shipping_method_id:
            if selected_shipping_method_id == 'free':
                selected_shipping = {
                    'id': 'free',
                    'name': 'Free Shipping',
                    'price': '0.00'
                }
                shipping_cost = Decimal('0')
            else:
                for method in available_methods:
                    if method['id'] == selected_shipping_method_id:
                        selected_shipping = method
                        shipping_cost = Decimal(method['calculated_price'])
                        break
        elif available_methods:
            # Auto-select first available method (likely free shipping if eligible)
            selected_shipping = available_methods[0]
            shipping_cost = Decimal(selected_shipping['calculated_price'])
        
        # Handle coupon validation and calculation
        coupon_data = None
        coupon_discount = Decimal('0')
        if coupon_code:
            try:
                coupon = Coupon.objects.get(code=coupon_code, active=True)
                
                # Get user if provided
                user = None
                if user_id:
                    from django.contrib.auth import get_user_model
                    User = get_user_model()
                    try:
                        user = User.objects.get(id=user_id)
                    except User.DoesNotExist:
                        pass
                
                # Validate coupon
                is_valid, message = coupon.is_valid_for_cart(cart_items, user, cart_subtotal)
                
                if is_valid:
                    discount_breakdown = coupon.calculate_discount(cart_subtotal, shipping_cost)
                    coupon_discount = Decimal(str(discount_breakdown.get('product_discount', 0)))
                    shipping_discount = Decimal(str(discount_breakdown.get('shipping_discount', 0)))
                    
                    # Apply shipping discount
                    if shipping_discount > 0:
                        shipping_cost = max(Decimal('0'), shipping_cost - shipping_discount)
                    
                    coupon_data = {
                        'code': coupon.code,
                        'type': coupon.get_type_display(),
                        'discount_percent': str(coupon.discount_percent),
                        'product_discount': str(coupon_discount),
                        'shipping_discount': str(shipping_discount),
                        'total_discount': str(coupon_discount + shipping_discount),
                        'message': 'Coupon applied successfully'
                    }
                else:
                    coupon_data = {
                        'code': coupon_code,
                        'error': message,
                        'valid': False
                    }
            except Coupon.DoesNotExist:
                coupon_data = {
                    'code': coupon_code,
                    'error': 'Coupon not found or inactive',
                    'valid': False
                }
        
        # Calculate final totals
        discounted_subtotal = cart_subtotal - coupon_discount
        final_total = discounted_subtotal + shipping_cost
        
        # Prepare response
        response_data = {
            'success': True,
            'calculation_summary': {
                'cart_subtotal': str(cart_subtotal),
                'total_quantity': total_quantity,
                'shipping_cost': str(shipping_cost),
                'discount_amount': str(coupon_discount),
                'final_total': str(final_total),
                'currency': 'BDT',  # You might want to make this configurable
            },
            'cart_details': cart_analysis,
            'shipping_details': {
                'available_methods': available_methods,
                'selected_method': selected_shipping,
                'requires_split_shipping': shipping_analysis['requires_split_shipping'],
                'free_shipping_eligible': shipping_analysis['free_shipping_eligible'],
                'qualifying_free_rule': shipping_analysis['qualifying_free_rule'],
            },
            'coupon_details': coupon_data,
            'recommendations': {
                'optimal_shipping': available_methods[0] if available_methods else None,
                'savings_opportunities': [],
                'warnings': []
            }
        }
        
        # Add recommendations
        if not shipping_analysis['free_shipping_eligible'] and shipping_analysis['qualifying_free_rule'] is None:
            # Check how much more is needed for free shipping
            active_rules = FreeShippingRule.objects.filter(active=True).order_by('threshold_amount')
            for rule in active_rules:
                needed_amount = rule.threshold_amount - cart_subtotal
                if needed_amount > 0:
                    response_data['recommendations']['savings_opportunities'].append({
                        'type': 'free_shipping',
                        'message': f'Add ৳{float(needed_amount) * 110:,.0f} more for free shipping',
                        'amount_needed': str(needed_amount),
                        'threshold': str(rule.threshold_amount)
                    })
                    break
        
        if shipping_analysis['requires_split_shipping']:
            response_data['recommendations']['warnings'].append({
                'type': 'split_shipping',
                'message': 'Items require different shipping methods - split shipment may be needed',
                'severity': 'warning'
            })
        
        return Response(response_data, status=status.HTTP_200_OK)
        
    except Exception as e:
        logger.error(f"Error in enhanced_checkout_calculation: {str(e)}", exc_info=True)
        return Response({
            'error': f'Internal server error: {str(e)}'
        }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(['GET'])
@permission_classes([permissions.AllowAny])
def debug_orders_api(request):
    """Debug endpoint to check orders and users"""
    try:
        from django.contrib.auth import get_user_model
        User = get_user_model()
        
        # Get counts
        total_orders = Order.objects.count()
        total_users = User.objects.count()
        
        # Get current user info
        user_info = {
            'is_authenticated': request.user.is_authenticated,
            'user_id': request.user.id if request.user.is_authenticated else None,
            'username': str(request.user) if request.user.is_authenticated else None,
            'email': request.user.email if request.user.is_authenticated else None,
        }
        
        # Check authorization header
        auth_header = request.META.get('HTTP_AUTHORIZATION', '')
        
        # Get all orders with user info
        orders_data = []
        for order in Order.objects.all()[:10]:  # Limit to first 10
            orders_data.append({
                'order_number': order.order_number,
                'user_id': order.user_id,
                'customer_email': order.customer_email,
                'status': order.status,
                'total_amount': str(order.total_amount),
                'ordered_at': order.ordered_at.isoformat() if order.ordered_at else None,
            })
        
        # Get all users
        users_data = []
        for user in User.objects.all()[:10]:  # Limit to first 10
            users_data.append({
                'id': user.id,
                'email': user.email,
                'is_active': user.is_active,
            })
        
        # Test the filtering logic for current user
        user_orders = []
        if request.user.is_authenticated:
            user_specific_orders = Order.objects.filter(user=request.user)
            for order in user_specific_orders:
                user_orders.append({
                    'order_number': order.order_number,
                    'total_amount': str(order.total_amount),
                })
        
        # Check if user parameter is provided
        user_param = request.GET.get('user')
        filtered_orders = []
        if user_param:
            try:
                filtered_orders_qs = Order.objects.filter(user__id=user_param)
                for order in filtered_orders_qs:
                    filtered_orders.append({
                        'order_number': order.order_number,
                        'total_amount': str(order.total_amount),
                    })
            except Exception as e:
                logger.exception(f"Error filtering orders by user {user_param}")
        
        return Response({
            'debug_info': {
                'total_orders': total_orders,
                'total_users': total_users,
                'current_user': user_info,
                'user_param': user_param,
                'auth_header_present': bool(auth_header),
                'auth_header_starts_with_bearer': auth_header.startswith('Bearer '),
            },
            'orders': orders_data,
            'users': users_data,
            'user_specific_orders': user_orders,
            'filtered_orders': filtered_orders,
        })
        
    except Exception as e:
        logger.exception("Error in debug orders API")
        return Response({
            'error': str(e),
            'debug_info': {
                'total_orders': 'error',
                'total_users': 'error',
            }
        }, status=500)


# ── Invoice Generation ────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def order_invoice(request, order_number):
    """
    GET /api/orders/invoice/<order_number>/
    Returns an HTML invoice page. Add ?download=1 to get it as a downloadable file.
    """
    try:
        order = Order.objects.select_related(
            'user', 'shipping_address', 'shipping_method'
        ).get(order_number=order_number)
    except Order.DoesNotExist:
        return Response({'error': 'Order not found'}, status=404)

    # Permission check: owner, vendor of items, or admin
    user = request.user
    is_owner = order.user_id == user.id
    is_admin = user.user_type == 'ADMIN'
    is_vendor = False
    if user.user_type == 'VENDOR' and user.shops.exists():
        from products.models import Product
        vendor_product_ids = Product.objects.filter(
            shop__owner=user
        ).values_list('id', flat=True)
        is_vendor = order.items.filter(product_id__in=vendor_product_ids).exists()

    if not (is_owner or is_admin or is_vendor):
        return Response({'error': 'Permission denied'}, status=403)

    items = order.items.select_related('product', 'color', 'size').all()
    items_with_totals = []
    subtotal = Decimal('0.00')
    for item in items:
        line_total = item.quantity * item.unit_price
        subtotal += line_total
        items_with_totals.append(type('obj', (), {
            'product': item.product,
            'color': item.color,
            'size': item.size,
            'quantity': item.quantity,
            'unit_price': item.unit_price,
            'line_total': line_total,
        }))

    shipping_cost = Decimal('0.00')
    if order.shipping_method:
        shipping_cost = order.total_amount - subtotal
        if shipping_cost < 0:
            shipping_cost = Decimal('0.00')

    discount = subtotal + shipping_cost - order.total_amount
    if discount < 0:
        discount = Decimal('0.00')

    payment = None
    try:
        payment = order.payment
    except OrderPayment.DoesNotExist:
        pass

    from website.models import SiteSettings
    try:
        site = SiteSettings.objects.first()
        site_name = site.site_name if site else 'iCommerce'
        site_email = site.contact_email if site else ''
        site_phone = site.contact_phone if site else ''
        site_tagline = getattr(site, 'tagline', '')
    except Exception:
        site_name, site_email, site_phone, site_tagline = 'iCommerce', '', '', ''

    context = {
        'order': order,
        'items': items_with_totals,
        'subtotal': subtotal,
        'shipping_cost': shipping_cost,
        'discount': discount,
        'payment': payment,
        'site_name': site_name,
        'site_email': site_email,
        'site_phone': site_phone,
        'site_tagline': site_tagline,
    }

    html = render_to_string('invoice/invoice.html', context)

    if request.query_params.get('download'):
        response = HttpResponse(html, content_type='text/html')
        response['Content-Disposition'] = f'attachment; filename="invoice_{order.order_number}.html"'
        return response

    return HttpResponse(html, content_type='text/html')


class IsStrictAdmin(permissions.BasePermission):
    """Allow only ADMIN / superuser accounts (never STAFF or wholesale users)."""
    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if user.__class__.__name__ == 'WholesaleUser':
            return False
        ut = str(getattr(user, 'user_type', '') or '').upper()
        if ut == 'STAFF':
            return False
        return bool(user.is_superuser or ut == 'ADMIN')


class OrderAuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Immutable read-only audit log endpoint for administrators:
    GET /api/orders/audit-logs/
    """
    serializer_class = OrderAuditLogSerializer
    permission_classes = [IsStrictAdmin]
    pagination_class = StandardResultsSetPagination

    def get_queryset(self):
        qs = OrderAuditLog.objects.select_related('order', 'actor').order_by('-created_at')
        params = self.request.query_params

        order_number = (params.get('order_number') or '').strip()
        if order_number:
            qs = qs.filter(order_number__icontains=order_number)

        action = (params.get('action') or '').strip()
        if action and action != 'ALL':
            qs = qs.filter(action=action)

        actor_role = (params.get('actor_role') or '').strip()
        if actor_role and actor_role != 'ALL':
            qs = qs.filter(actor_role__iexact=actor_role)

        date_from = (params.get('date_from') or '').strip()
        if date_from:
            qs = qs.filter(created_at__date__gte=date_from)

        date_to = (params.get('date_to') or '').strip()
        if date_to:
            qs = qs.filter(created_at__date__lte=date_to)

        search = (params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(order_number__icontains=search)
                | Q(product_name__icontains=search)
                | Q(actor_name__icontains=search)
                | Q(actor_email__icontains=search)
                | Q(summary__icontains=search)
                | Q(reason__icontains=search)
            )

        return qs