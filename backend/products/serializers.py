# products/serializers.py
import json
from rest_framework import serializers
from django.db.models import Q
from .models import *
from shops.serializers import ShopSerializer
from orders.models import OrderItem
from stores.models import Store


class FlexibleJSONListField(serializers.JSONField):
    """Accepts native lists or JSON-encoded list strings from FormData."""

    def to_internal_value(self, data):
        if data in (None, '', 'null', 'None'):
            return []
        if isinstance(data, str):
            try:
                parsed = json.loads(data)
            except Exception as exc:
                raise serializers.ValidationError("Invalid JSON format.") from exc
            if parsed is None:
                return []
            if not isinstance(parsed, list):
                raise serializers.ValidationError("Expected a JSON array.")
            return parsed
        return super().to_internal_value(data)


class ProductDetailSettingsSerializer(serializers.ModelSerializer):
    promo_card_image_url = serializers.SerializerMethodField()
    farm_story_image_url = serializers.SerializerMethodField()
    default_trust_badges = FlexibleJSONListField(required=False)
    default_highlights = FlexibleJSONListField(required=False)
    farm_story_stats = FlexibleJSONListField(required=False)

    class Meta:
        model = ProductDetailSettings
        fields = [
            'id',
            'default_trust_badges',
            'default_highlights',
            'promo_card_title',
            'promo_card_image',
            'promo_card_image_url',
            'farm_story_eyebrow',
            'farm_story_title',
            'farm_story_description',
            'farm_story_cta_text',
            'farm_story_cta_url',
            'farm_story_image',
            'farm_story_image_url',
            'farm_story_stats',
            'shipping_info_title',
            'shipping_info',
            'return_policy_title',
            'return_policy',
            'updated_at',
        ]
        extra_kwargs = {
            'promo_card_image': {'allow_null': True, 'required': False},
            'farm_story_image': {'allow_null': True, 'required': False},
        }

    def _build_url(self, image_field):
        if image_field and hasattr(image_field, 'url'):
            request = self.context.get('request')
            return request.build_absolute_uri(image_field.url) if request else image_field.url
        return None

    def get_promo_card_image_url(self, obj):
        return self._build_url(obj.promo_card_image)

    def get_farm_story_image_url(self, obj):
        return self._build_url(obj.farm_story_image)

class ProductStoreSerializer(serializers.ModelSerializer):
    class Meta:
        model = Store
        fields = ['id', 'name', 'slug']

class ProductStoreStockSerializer(serializers.ModelSerializer):
    store_name = serializers.CharField(source='store.name', read_only=True)
    class Meta:
        model = ProductStoreStock
        fields = ['id', 'store', 'store_name', 'stock']

class BrandSerializer(serializers.ModelSerializer):
    logo_url = serializers.SerializerMethodField()
    
    class Meta:
        model = Brand
        fields = ['id', 'name', 'slug', 'logo', 'logo_url', 'description', 'website', 'is_active']
        extra_kwargs = {
            'slug': {'required': False, 'allow_blank': True, 'validators': []},
        }
    
    def get_logo_url(self, obj):
        request = self.context.get('request')
        if obj.logo and hasattr(obj.logo, 'url'):
            if request:
                return request.build_absolute_uri(obj.logo.url)
            return obj.logo.url
        return None

class ColorSerializer(serializers.ModelSerializer):
    class Meta:
        model = Color
        fields = ['id', 'name', 'hex_code']

class SizeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Size
        fields = ['id', 'name']

class DisplayUnitSerializer(serializers.ModelSerializer):
    parent_unit_name = serializers.CharField(source='parent_unit.name', read_only=True, default=None)
    parent_unit_abbreviation = serializers.CharField(source='parent_unit.abbreviation', read_only=True, default=None)

    class Meta:
        model = DisplayUnit
        fields = [
            'id', 'name', 'abbreviation',
            'parent_unit', 'parent_unit_name', 'parent_unit_abbreviation',
            'factor', 'created_at',
        ]

    def validate_factor(self, value):
        from decimal import Decimal
        if value is None or value <= Decimal('0'):
            raise serializers.ValidationError("Multiplier factor must be greater than 0.")
        return value

    def validate(self, attrs):
        parent = attrs.get('parent_unit')
        if self.instance and parent and parent.pk == self.instance.pk:
            raise serializers.ValidationError({"parent_unit": "A unit cannot be its own base unit."})
        return super().validate(attrs)

def _generate_unique_slug(model_cls, name, instance=None, max_length=255):
    from django.utils.text import slugify
    import uuid

    base_slug = slugify(name or '')[:max_length].rstrip('-')
    if not base_slug:
        base_slug = f"{model_cls.__name__.lower()}-{uuid.uuid4().hex[:8]}"[:max_length]

    unique_slug = base_slug
    counter = 1
    qs = model_cls.objects.all()
    if instance and instance.pk:
        qs = qs.exclude(pk=instance.pk)

    while qs.filter(slug__iexact=unique_slug).exists():
        suffix = f"-{counter}"
        unique_slug = f"{base_slug[:max_length - len(suffix)].rstrip('-')}{suffix}"
        counter += 1

    return unique_slug


class SubCategorySerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()
    category_name = serializers.CharField(source='category.name', read_only=True)
    total_products = serializers.SerializerMethodField()

    class Meta:
        model = SubCategory
        fields = ['id','name','slug','image','image_url','category', 'category_name', 'total_products']
        validators = []
        extra_kwargs = {
            'slug': {'required': False, 'allow_blank': True, 'validators': []},
            'image': {'required': False, 'allow_null': True},
        }

    def validate(self, attrs):
        name = attrs.get('name', getattr(self.instance, 'name', None))
        category = attrs.get('category', getattr(self.instance, 'category', None))
        slug_provided = 'slug' in attrs
        raw_slug = attrs.get('slug')
        
        if name and category:
            qs = SubCategory.objects.filter(name__iexact=name, category=category)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"name": "this name is already exist"})

        name_changed = bool(self.instance and 'name' in attrs and attrs['name'] != self.instance.name)
        if (slug_provided and not (raw_slug or '').strip()) or (
            name_changed and (not slug_provided or raw_slug == self.instance.slug)
        ):
            attrs['slug'] = _generate_unique_slug(SubCategory, name, instance=self.instance, max_length=50)
        elif not self.instance and not (raw_slug or '').strip():
            attrs['slug'] = _generate_unique_slug(SubCategory, name, instance=None, max_length=50)

        slug = attrs.get('slug', getattr(self.instance, 'slug', None))
        if slug:
            qs = SubCategory.objects.filter(slug__iexact=slug)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"name": "this name is already exist"})
                
        return super().validate(attrs)

    def get_total_products(self, obj):
        return getattr(obj, 'total_products', obj.products.count())

    def get_image_url(self, obj):
        request = self.context.get('request')
        if obj.image and hasattr(obj.image, 'url'):
            if request:
                return request.build_absolute_uri(obj.image.url)
            return obj.image.url
        return None

class CategorySerializer(serializers.ModelSerializer):
    subcategories = SubCategorySerializer(many=True, read_only=True)
    total_products = serializers.SerializerMethodField()
    sub_category_count = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()

    class Meta:
        model = Category
        fields = [
            'id', 'name', 'slug', 'image', 'image_url',
            'subcategories', 'total_products', 'sub_category_count'
        ]
        extra_kwargs = {
            'name': {'validators': []},
            'slug': {'required': False, 'allow_blank': True, 'validators': []},
            'image': {'required': False, 'allow_null': True},
        }

    def get_total_products(self, obj):
        from products.models import Product
        return Product.objects.filter(
            Q(category=obj) | Q(sub_category__category=obj)
        ).distinct().count()

    def get_sub_category_count(self, obj):
        if hasattr(obj, 'sub_category_count'):
            return obj.sub_category_count
        return obj.subcategories.count()

    def validate(self, attrs):
        name = attrs.get('name', getattr(self.instance, 'name', None))
        slug_provided = 'slug' in attrs
        raw_slug = attrs.get('slug')

        if name:
            qs = Category.objects.filter(name__iexact=name)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"name": "this name is already exist"})

        name_changed = bool(self.instance and 'name' in attrs and attrs['name'] != self.instance.name)
        if (slug_provided and not (raw_slug or '').strip()) or (
            name_changed and (not slug_provided or raw_slug == self.instance.slug)
        ):
            attrs['slug'] = _generate_unique_slug(Category, name, instance=self.instance, max_length=255)
        elif not self.instance and not (raw_slug or '').strip():
            attrs['slug'] = _generate_unique_slug(Category, name, instance=None, max_length=255)

        slug = attrs.get('slug', getattr(self.instance, 'slug', None))
        if slug:
            qs = Category.objects.filter(slug__iexact=slug)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"name": "this name is already exist"})

        return super().validate(attrs)

    def get_image_url(self, obj):
        request = self.context.get('request')
        if obj.image and hasattr(obj.image, 'url'):
            if request:
                return request.build_absolute_uri(obj.image.url)
            return obj.image.url
        return None

class ProductSpecificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductSpecification
        fields = ['name', 'value']

class ProductAdditionalImageSerializer(serializers.ModelSerializer):
    image = serializers.SerializerMethodField()
    class Meta:
        model = ProductAdditionalImage
        fields = ['id', 'image']
    def get_image(self, obj):
        request = self.context.get('request')
        if obj.image and hasattr(obj.image, 'url'):
            return request.build_absolute_uri(obj.image.url)
        return None

class ProductUUIDOrSlugField(serializers.RelatedField):
    """Accept either a Product UUID or a Product slug on input."""

    def to_internal_value(self, data):
        if isinstance(data, Product):
            return data
        val = str(data).strip() if data is not None else ''
        if not val:
            raise serializers.ValidationError('Product UUID or slug is required.')

        import uuid
        try:
            parsed_uuid = uuid.UUID(val)
            product = self.get_queryset().filter(id=parsed_uuid).first()
            if product is None:
                raise serializers.ValidationError(f'Product with ID "{val}" does not exist.')
            return product
        except ValueError:
            product = self.get_queryset().filter(slug=val).first()
            if product is None:
                raise serializers.ValidationError(f'Product with slug "{val}" does not exist.')
            return product

    def to_representation(self, value):
        return str(value.id)


class ReviewSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_slug = serializers.CharField(source='product.slug', read_only=True)

    class Meta:
        model = Review
        fields = ['id', 'user', 'product', 'product_slug', 'product_name', 'rating', 'comment', 'created_at']

    def get_user(self, obj):
        u = obj.user
        full_name = getattr(u, 'name', '') or ''
        parts = full_name.strip().split(' ', 1)
        first = parts[0] if parts[0] else u.email.split('@')[0]
        last = parts[1] if len(parts) > 1 else ''
        return {
            'first_name': first,
            'last_name': last,
        }

class ReviewCreateSerializer(serializers.ModelSerializer):
    product = ProductUUIDOrSlugField(queryset=Product.objects.all())
    product_slug = serializers.CharField(source='product.slug', read_only=True)

    class Meta:
        model = Review
        fields = ['id', 'product', 'product_slug', 'rating', 'comment', 'created_at']
        read_only_fields = ['id', 'product_slug', 'created_at']

    def validate(self, attrs):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            raise serializers.ValidationError("Authentication required.")
            
        user = request.user
        product = attrs.get('product')

        # Only true admins (superuser or ADMIN user_type) can bypass purchase check
        # NOTE: STAFF users must go through the same review purchase check
        if user.is_superuser or getattr(user, 'user_type', '') == 'ADMIN':
            return attrs

        has_purchased = OrderItem.objects.filter(
            Q(order__user=user) | Q(order__wholesale_user=user) | Q(order__customer_email=user.email),
            order__status='DELIVERED',
            product=product
        ).exists()

        if not has_purchased:
            raise serializers.ValidationError({"detail": "You can only review products you have purchased and received."})

        review_exists = Review.objects.filter(user=user, product=product)
        if self.instance:
            review_exists = review_exists.exclude(id=self.instance.id)
            
        if review_exists.exists():
            raise serializers.ValidationError({"detail": "You have already reviewed this product."})

        return attrs

class ProductSerializer(serializers.ModelSerializer):
    shop = ShopSerializer(read_only=True)
    stores = ProductStoreSerializer(many=True, read_only=True)
    brand = BrandSerializer(read_only=True)
    category = CategorySerializer(read_only=True)
    sub_category = SubCategorySerializer(read_only=True)
    shipping_category = CategorySerializer(read_only=True)
    specifications = ProductSpecificationSerializer(many=True, read_only=True)
    additional_images = ProductAdditionalImageSerializer(many=True, read_only=True)
    reviews = ReviewSerializer(many=True, read_only=True)
    colors = ColorSerializer(many=True, read_only=True)
    sizes = SizeSerializer(many=True, read_only=True)
    store_stocks = ProductStoreStockSerializer(many=True, read_only=True)
    thumbnail_url = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField()
    review_count = serializers.SerializerMethodField()
    order_count = serializers.SerializerMethodField()
    user_can_review = serializers.SerializerMethodField()

    created_by_name = serializers.CharField(source='created_by.name', read_only=True)
    updated_by_name = serializers.CharField(source='updated_by.name', read_only=True)
    created_by_role = serializers.CharField(source='created_by.user_type', read_only=True)
    updated_by_role = serializers.CharField(source='updated_by.user_type', read_only=True)
    deleted_by_name = serializers.CharField(source='deleted_by.name', read_only=True, default=None)
    variants = serializers.SerializerMethodField()
    promo_card_image_url = serializers.SerializerMethodField()
    farm_story_image_url = serializers.SerializerMethodField()
    detail_defaults = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = [
            'id', 'shop', 'stores', 'brand', 'name', 'slug', 'description', 'short_description',
            'nutritional_info', 'nutrition_serving_size', 'highlights', 'trust_badges',
            'promo_card_title', 'promo_card_image_url',
            'shipping_info_title', 'shipping_info', 'return_policy_title', 'return_policy',
            'farm_story_eyebrow', 'farm_story_title', 'farm_story_description',
            'farm_story_cta_text', 'farm_story_cta_url', 'farm_story_image_url', 'farm_story_stats',
            'detail_defaults',
            'category', 'sub_category', 'shipping_category',
            'price', 'discount_price', 'wholesale_price', 'wholesale_discount_price', 'restaurant_price', 'restaurant_discount_price', 
            'minimum_purchase', 'restaurant_minimum_purchase', 'tax_rate', 'stock', 'wholesale_stock', 'restaurant_stock',
            'is_unlimited_stock', 'is_unlimited_wholesale_stock', 'is_unlimited_restaurant_stock', 'is_active',
            'weight', 'length', 'width', 'height',  # Added physical properties for shipping
            'thumbnail_url', 'specifications', 'additional_images',
            'origin', 'unit', 'wholesale_unit', 'restaurant_unit', 'badge', 'badge_color', 'variant', 'variants',
            'colors', 'sizes', 'reviews', 'rating', 'review_count', 'order_count', 'user_can_review',
            'store_stocks',
            'created_at', 'updated_at', 'created_by_name', 'updated_by_name',
            'created_by_role', 'updated_by_role',
            'is_deleted', 'deleted_at', 'deleted_by_name',
        ]

    def _build_image_url(self, image_field):
        request = self.context.get('request')
        if image_field and hasattr(image_field, 'url'):
            if request:
                return request.build_absolute_uri(image_field.url)
            return image_field.url
        return None

    def get_promo_card_image_url(self, obj):
        return self._build_image_url(obj.promo_card_image)

    def get_farm_story_image_url(self, obj):
        return self._build_image_url(obj.farm_story_image)

    def get_detail_defaults(self, obj):
        if not self.context.get('include_detail_defaults'):
            return None
        cached = self.context.get('_cached_detail_defaults')
        if cached is not None:
            return cached
        solo = ProductDetailSettings.get_solo()
        data = ProductDetailSettingsSerializer(solo, context=self.context).data
        self.context['_cached_detail_defaults'] = data
        return data

    def get_variants(self, obj):
        if not obj.name:
            return []
        siblings = Product.objects.filter(
            name__iexact=obj.name,
            is_active=True
        ).exclude(variant__isnull=True).exclude(variant='').order_by('variant')

        all_variants = list(siblings)
        if len(all_variants) <= 1:
            return []

        return [
            {
                "id": str(s.id),
                "name": s.name,
                "slug": s.slug,
                "variant": s.variant,
                "price": str(s.price),
                "discount_price": str(s.discount_price) if s.discount_price else None,
                "wholesale_price": str(s.wholesale_price) if s.wholesale_price else None,
                "restaurant_price": str(s.restaurant_price) if s.restaurant_price else None,
                "stock": s.stock,
                "is_unlimited_stock": s.is_unlimited_stock,
                "is_unlimited_wholesale_stock": s.is_unlimited_wholesale_stock,
                "is_unlimited_restaurant_stock": s.is_unlimited_restaurant_stock,
                "unit": s.unit,
            }
            for s in all_variants
        ]
        
    def get_thumbnail_url(self, obj):
        request = self.context.get('request')
        if obj.thumbnail and hasattr(obj.thumbnail, 'url'):
            if request:
                return request.build_absolute_uri(obj.thumbnail.url)
            return obj.thumbnail.url
        return None
        
    def get_rating(self, obj):
        from django.db.models import Avg
        return obj.reviews.aggregate(Avg('rating'))['rating__avg'] or 0

    def get_review_count(self, obj):
        return obj.reviews.count()

    def get_order_count(self, obj):
        return int(getattr(obj, 'total_ordered', 0) or 0)
        
    def get_user_can_review(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return {"can_review": False, "message": "Please log in to submit a review."}
        
        user = request.user
        # Only true admins (superuser or ADMIN user_type) can bypass purchase check
        # NOTE: STAFF users are NOT treated as admin
        if getattr(user, 'is_superuser', False) or getattr(user, 'user_type', '') == 'ADMIN':
            return {"can_review": True, "message": ""}
            
        if user.__class__.__name__ == 'WholesaleUser':
            has_purchased = OrderItem.objects.filter(
                order__customer_email=user.email,
                order__status='DELIVERED',
                product=obj
            ).exists()
            if not has_purchased:
                return {"can_review": False, "message": "You can only review products you have purchased and received."}
            return {"can_review": True, "message": ""}
        else:
            has_purchased = OrderItem.objects.filter(
                Q(order__user=user) | Q(order__customer_email=user.email),
                order__status='DELIVERED',
                product=obj
            ).exists()
            
            if not has_purchased:
                return {"can_review": False, "message": "You can only review products you have purchased and received."}
                
            if Review.objects.filter(user=user, product=obj).exists():
                return {"can_review": False, "message": "You have already reviewed this product."}
                
            return {"can_review": True, "message": ""}

    def to_representation(self, instance):
        """
        Custom representation to handle dynamic pricing based on user type and wholesaler approval status
        """
        data = super().to_representation(instance)
        request = self.context.get('request')
        
        # Initialize user context info
        user_context = {
            'is_wholesaler': False,
            'is_approved_wholesaler': False,
            'wholesaler_status': None,
            'is_restaurant': False,
            'is_approved_restaurant': False,
            'restaurant_status': None,
            'is_admin': False
        }
        
        # Check if user is authenticated and get wholesaler info
        if (request and hasattr(request, 'user') and request.user and request.user.is_authenticated):
            user = request.user
            user_type = getattr(user, 'user_type', '')
            if not user_type and user.__class__.__name__ == 'WholesaleUser':
                user_type = 'WHOLESALER'

            # Helper to check approval status
            is_approved = False
            status_str = 'PENDING'
            try:
                if hasattr(user, 'wholesaler_profile'):
                    profile = user.wholesaler_profile
                    status_str = str(getattr(profile, 'approval_status', 'PENDING')).upper()
                    if status_str == 'APPROVED':
                        is_approved = True
                if not is_approved and hasattr(user, 'status'):
                    status_str = str(user.status).upper()
                    if status_str in ['APPROVED', 'APPLICATIONSTATUS.APPROVED']:
                        is_approved = True
                if not is_approved and hasattr(user, 'is_approved'):
                    is_approved = bool(user.is_approved)
            except Exception:
                status_str = 'PENDING'

            # Only superusers and ADMIN user_type are treated as admin
            if user.is_superuser or user_type == 'ADMIN':
                user_context['is_admin'] = True
            elif user_type in ['WHOLESALER', 'INTERNAL_WHOLESALE']:
                user_context['is_wholesaler'] = True
                user_context['wholesaler_status'] = status_str
                if is_approved:
                    user_context['is_approved_wholesaler'] = True
            elif user_type in ['RESTAURANT', 'EXTERNAL_WHOLESALE']:
                user_context['is_restaurant'] = True
                user_context['restaurant_status'] = status_str
                if is_approved:
                    user_context['is_approved_restaurant'] = True
        
        # Add user context to response for frontend logic
        data['_user_context'] = user_context
        
        # Handle pricing data based on user type and approval status
        if user_context['is_admin']:
            # Admins see everything, do nothing
            pass
        elif user_context['is_approved_restaurant']:
            # For approved restaurant / external wholesale users:
            # Map external wholesale (restaurant) pricing & min purchase & unit & stock into wholesale fields
            res_price = instance.restaurant_price
            res_discount = instance.restaurant_discount_price
            
            effective_res_price = None
            effective_res_discount = None

            if res_discount and res_discount >= 1:
                if res_price and res_price > res_discount:
                    effective_res_price = res_price
                    effective_res_discount = res_discount
                else:
                    effective_res_price = res_discount
            elif res_price and res_price >= 1:
                effective_res_price = res_price

            if effective_res_price:
                data['wholesale_price'] = effective_res_price
                if effective_res_discount:
                    data['wholesale_discount_price'] = effective_res_discount
                else:
                    data.pop('wholesale_discount_price', None)
                data['minimum_purchase'] = instance.restaurant_minimum_purchase or 1
                if instance.restaurant_unit:
                    data['wholesale_unit'] = instance.restaurant_unit
                if instance.is_unlimited_restaurant_stock:
                    data['wholesale_stock'] = 999999
                    data['stock'] = 999999
                    data['is_unlimited_stock'] = True
                elif instance.restaurant_stock is not None:
                    data['wholesale_stock'] = instance.restaurant_stock
                    data['stock'] = instance.restaurant_stock
                    data['is_unlimited_stock'] = False
            else:
                data.pop('wholesale_price', None)
                data.pop('wholesale_discount_price', None)
                data.pop('minimum_purchase', None)
                
            data.pop('restaurant_price', None)
            data.pop('restaurant_discount_price', None)
            data.pop('restaurant_unit', None)
            data.pop('restaurant_stock', None)
            data.pop('restaurant_minimum_purchase', None)
            data.pop('is_unlimited_wholesale_stock', None)
            data.pop('is_unlimited_restaurant_stock', None)
        elif user_context['is_approved_wholesaler']:
            # For approved internal wholesalers: remove restaurant fields
            data.pop('restaurant_price', None)
            data.pop('restaurant_discount_price', None)
            data.pop('restaurant_unit', None)
            data.pop('restaurant_stock', None)
            data.pop('restaurant_minimum_purchase', None)
            data.pop('is_unlimited_wholesale_stock', None)
            data.pop('is_unlimited_restaurant_stock', None)
            
            wholesale_price = instance.wholesale_price
            wholesale_discount = instance.wholesale_discount_price

            effective_ws_price = None
            effective_ws_discount = None

            if wholesale_discount and wholesale_discount >= 1:
                if wholesale_price and wholesale_price > wholesale_discount:
                    effective_ws_price = wholesale_price
                    effective_ws_discount = wholesale_discount
                else:
                    effective_ws_price = wholesale_discount
            elif wholesale_price and wholesale_price >= 1:
                effective_ws_price = wholesale_price

            if not effective_ws_price:
                data.pop('wholesale_price', None)
                data.pop('wholesale_discount_price', None)
                data.pop('minimum_purchase', None)
            else:
                data['wholesale_price'] = effective_ws_price
                if effective_ws_discount:
                    data['wholesale_discount_price'] = effective_ws_discount
                else:
                    data.pop('wholesale_discount_price', None)
                data['minimum_purchase'] = instance.minimum_purchase or 1
                if instance.wholesale_unit:
                    data['wholesale_unit'] = instance.wholesale_unit
                if instance.is_unlimited_wholesale_stock:
                    data['wholesale_stock'] = 999999
                    data['stock'] = 999999
                    data['is_unlimited_stock'] = True
                elif instance.wholesale_stock is not None:
                    data['wholesale_stock'] = instance.wholesale_stock
                    data['stock'] = instance.wholesale_stock
                    data['is_unlimited_stock'] = False
        else:
            # For non-approved wholesalers, non-approved restaurants, customers, and unauthenticated users: 
            # Remove wholesale and restaurant price fields for security
            if instance.is_unlimited_stock:
                data['stock'] = 999999
                data['is_unlimited_stock'] = True
            data.pop('wholesale_price', None)
            data.pop('wholesale_discount_price', None)
            data.pop('wholesale_unit', None)
            data.pop('wholesale_stock', None)
            data.pop('minimum_purchase', None)
            data.pop('restaurant_price', None)
            data.pop('restaurant_discount_price', None)
            data.pop('restaurant_unit', None)
            data.pop('restaurant_stock', None)
            data.pop('restaurant_minimum_purchase', None)
            data.pop('is_unlimited_wholesale_stock', None)
            data.pop('is_unlimited_restaurant_stock', None)
        
        if not self.context.get('include_detail_defaults'):
            data.pop('detail_defaults', None)

        return data


class ProductWriteSerializer(serializers.ModelSerializer):
    """
    Write-only serializer for creating/updating products.
    Accepts FK IDs for brand, sub_category, shipping_category, shop,
    and lists of IDs for colors and sizes.
    """
    # Explicit declarations so DRF uses CharField (not ModelField) for
    # CKEditor5Field — ModelField does not accept allow_blank.
    description = serializers.CharField(required=False, allow_blank=True, default='')
    short_description = serializers.CharField(required=False, allow_blank=True, default='')
    nutritional_info = serializers.CharField(required=False, allow_blank=True, default='')
    nutrition_serving_size = serializers.CharField(required=False, allow_blank=True, default='per 100g')
    highlights = FlexibleJSONListField(required=False)
    trust_badges = FlexibleJSONListField(required=False)
    promo_card_title = serializers.CharField(required=False, allow_blank=True, default='')
    shipping_info_title = serializers.CharField(required=False, allow_blank=True, default='')
    shipping_info = serializers.CharField(required=False, allow_blank=True, default='')
    return_policy_title = serializers.CharField(required=False, allow_blank=True, default='')
    return_policy = serializers.CharField(required=False, allow_blank=True, default='')
    farm_story_eyebrow = serializers.CharField(required=False, allow_blank=True, default='')
    farm_story_title = serializers.CharField(required=False, allow_blank=True, default='')
    farm_story_description = serializers.CharField(required=False, allow_blank=True, default='')
    farm_story_cta_text = serializers.CharField(required=False, allow_blank=True, default='')
    farm_story_cta_url = serializers.CharField(required=False, allow_blank=True, default='')
    farm_story_stats = FlexibleJSONListField(required=False)
    # Explicit slug to strip UniqueValidator on updates and allow blank.
    slug = serializers.SlugField(required=False, allow_blank=True, max_length=50, validators=[])

    class Meta:
        model = Product
        fields = [
            'shop', 'stores', 'brand', 'name', 'slug', 'description',
            'short_description', 'nutritional_info', 'nutrition_serving_size',
            'highlights', 'trust_badges',
            'promo_card_title', 'promo_card_image',
            'shipping_info_title', 'shipping_info',
            'return_policy_title', 'return_policy',
            'farm_story_eyebrow', 'farm_story_title', 'farm_story_description',
            'farm_story_cta_text', 'farm_story_cta_url', 'farm_story_image', 'farm_story_stats',
            'category', 'sub_category', 'shipping_category',
            'price', 'discount_price', 'wholesale_price', 'wholesale_discount_price',
            'restaurant_price', 'restaurant_discount_price',
            'minimum_purchase', 'restaurant_minimum_purchase', 'tax_rate',
            'origin', 'unit', 'wholesale_unit', 'restaurant_unit', 'badge', 'badge_color', 'variant',
            'stock', 'wholesale_stock', 'restaurant_stock',
            'is_unlimited_stock', 'is_unlimited_wholesale_stock', 'is_unlimited_restaurant_stock', 'is_active',
            'weight', 'length', 'width', 'height',
            'thumbnail', 'colors', 'sizes',
        ]
        extra_kwargs = {
            'shop':                    {'required': False},
            'stores':                  {'required': False, 'allow_empty': True},
            'brand':                   {'allow_null': True, 'required': False},
            'category':                {'allow_null': True, 'required': False},
            'sub_category':            {'allow_null': True, 'required': False},
            'shipping_category':       {'allow_null': True, 'required': False},
            'thumbnail':               {'allow_null': True, 'required': False},
            'promo_card_image':        {'allow_null': True, 'required': False},
            'farm_story_image':        {'allow_null': True, 'required': False},
            'discount_price':          {'allow_null': True, 'required': False},
            'wholesale_price':         {'allow_null': True, 'required': False},
            'wholesale_discount_price':{'allow_null': True, 'required': False},
            'restaurant_price':        {'allow_null': True, 'required': False},
            'restaurant_discount_price':{'allow_null': True, 'required': False},
            'minimum_purchase':        {'required': False},
            'restaurant_minimum_purchase': {'required': False, 'allow_null': True},
            'tax_rate':                {'required': False},
            'is_unlimited_stock':      {'required': False},
            'is_unlimited_wholesale_stock': {'required': False},
            'is_unlimited_restaurant_stock': {'required': False},
            'weight':                  {'allow_null': True, 'required': False},
            'length':                  {'allow_null': True, 'required': False},
            'width':                   {'allow_null': True, 'required': False},
            'height':                  {'allow_null': True, 'required': False},
            'colors':                  {'required': False},
            'sizes':                   {'required': False},
        }


class WishlistSerializer(serializers.ModelSerializer):
    product = ProductSerializer(read_only=True)
    product_id = serializers.UUIDField(write_only=True, required=True)

    class Meta:
        model = __import__('products.models', fromlist=['Wishlist']).Wishlist
        fields = ['id', 'product', 'product_id', 'created_at']
        read_only_fields = ['id', 'product', 'created_at']

    def create(self, validated_data):
        user = self.context['request'].user
        product_id = validated_data.pop('product_id')
        ProductModel = __import__('products.models', fromlist=['Product']).Product
        product = ProductModel.objects.get(id=product_id)
        wishlist, created = __import__('products.models', fromlist=['Wishlist']).Wishlist.objects.get_or_create(user=user, product=product)
        return wishlist

class OfferProductSummarySerializer(serializers.ModelSerializer):
    """Lightweight product payload for offer cards, offer detail grid, and dashboard selection."""
    category = CategorySerializer(read_only=True)
    sub_category = SubCategorySerializer(read_only=True)
    brand = BrandSerializer(read_only=True)
    additional_images = ProductAdditionalImageSerializer(many=True, read_only=True)
    thumbnail_url = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = [
            'id', 'name', 'slug', 'price', 'discount_price', 'wholesale_price', 'minimum_purchase',
            'stock', 'is_unlimited_stock', 'is_unlimited_wholesale_stock', 'is_unlimited_restaurant_stock',
            'is_active', 'thumbnail_url', 'additional_images', 'badge', 'badge_color', 'variant',
            'unit', 'short_description', 'category', 'sub_category', 'brand',
        ]

    def get_thumbnail_url(self, obj):
        request = self.context.get('request')
        if obj.thumbnail and hasattr(obj.thumbnail, 'url'):
            if request:
                return request.build_absolute_uri(obj.thumbnail.url)
            return obj.thumbnail.url
        return None


class OfferItemSerializer(serializers.ModelSerializer):
    product = OfferProductSummarySerializer(read_only=True)
    discount_percentage = serializers.SerializerMethodField()

    class Meta:
        model = OfferItem
        fields = ['id', 'product', 'offer_price', 'discount_percentage']

    def get_discount_percentage(self, obj):
        if obj.discount_percentage is not None:
            return float(obj.discount_percentage)
        try:
            orig = float(obj.product.price or 0)
            sale = float(obj.offer_price or 0)
            if orig > 0 and 0 <= sale < orig:
                return round(((orig - sale) / orig) * 100, 2)
        except Exception:
            pass
        return 0.0


class OfferSerializer(serializers.ModelSerializer):
    banner_image_url = serializers.SerializerMethodField()
    items_data = serializers.CharField(write_only=True, required=False, allow_blank=True)
    items = serializers.SerializerMethodField()

    class Meta:
        model = Offer
        fields = [
            'id', 'title', 'slug', 'banner_image', 'banner_image_url', 'description',
            'start_date', 'end_date', 'is_active', 'created_at', 'items_data', 'items',
        ]
        extra_kwargs = {
            'slug': {'required': False, 'allow_blank': True},
            'banner_image': {'required': False, 'allow_null': True},
        }

    def get_items(self, obj):
        """Return offer items using the viewset prefetch cache to avoid N+1 queries."""
        qs = obj.items.all()
        return OfferItemSerializer(qs, many=True, context=self.context).data

    def get_banner_image_url(self, obj):
        request = self.context.get('request')
        if obj.banner_image and hasattr(obj.banner_image, 'url'):
            if request:
                return request.build_absolute_uri(obj.banner_image.url)
            return obj.banner_image.url
        return None

    def create(self, validated_data):
        items_json = validated_data.pop('items_data', None)
        offer = super().create(validated_data)
        if items_json is not None:
            self._handle_items(offer, items_json)
        return offer

    def update(self, instance, validated_data):
        items_json = validated_data.pop('items_data', None)
        offer = super().update(instance, validated_data)
        if items_json is not None:
            self._handle_items(offer, items_json)
        return offer

    def _handle_items(self, offer, items_json):
        from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

        if items_json in (None, ''):
            return
        try:
            items = json.loads(items_json) if isinstance(items_json, str) else items_json
        except Exception as exc:
            raise serializers.ValidationError({'items_data': 'Invalid items payload.'}) from exc

        if not isinstance(items, list):
            raise serializers.ValidationError({'items_data': 'Expected a list of offer items.'})

        product_ids = [item.get('product_id') or item.get('id') for item in items if isinstance(item, dict)]
        product_ids = [pid for pid in product_ids if pid]
        products_by_id = Product.objects.in_bulk(product_ids) if product_ids else {}

        offer_items = []
        seen_ids = set()
        for item in items:
            if not isinstance(item, dict):
                continue
            product_id = item.get('product_id') or item.get('id')
            if not product_id or str(product_id) in seen_ids:
                continue
            product = products_by_id.get(product_id)
            if not product:
                # Handle UUID/string mismatch if in_bulk keys are UUID objects
                for k, prod_obj in products_by_id.items():
                    if str(k) == str(product_id):
                        product = prod_obj
                        break
            if not product:
                continue
            seen_ids.add(str(product_id))

            base_price = Decimal(str(product.price or 0))
            raw_pct = item.get('discount_percentage')
            raw_price = item.get('offer_price')

            pct_val = None
            if raw_pct not in (None, '', 'null'):
                try:
                    pct_val = Decimal(str(raw_pct))
                    pct_val = max(Decimal('0'), min(Decimal('100'), pct_val)).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                except InvalidOperation:
                    pct_val = None

            price_val = None
            if raw_price not in (None, '', 'null'):
                try:
                    price_val = max(Decimal('0'), Decimal(str(raw_price))).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
                except InvalidOperation:
                    price_val = None

            if price_val is None and pct_val is not None:
                price_val = (base_price * (Decimal('1') - pct_val / Decimal('100'))).quantize(
                    Decimal('0.01'), rounding=ROUND_HALF_UP
                )
            elif pct_val is None and price_val is not None and base_price > 0 and price_val < base_price:
                pct_val = (((base_price - price_val) / base_price) * Decimal('100')).quantize(
                    Decimal('0.01'), rounding=ROUND_HALF_UP
                )

            if price_val is None:
                continue

            offer_items.append(
                OfferItem(
                    offer=offer,
                    product=product,
                    offer_price=price_val,
                    discount_percentage=pct_val,
                )
            )

        offer.items.all().delete()
        if offer_items:
            OfferItem.objects.bulk_create(offer_items)


class OfferDetailSerializer(OfferSerializer):
    items = OfferItemSerializer(many=True, read_only=True)

    class Meta(OfferSerializer.Meta):
        fields = OfferSerializer.Meta.fields + ['items']
