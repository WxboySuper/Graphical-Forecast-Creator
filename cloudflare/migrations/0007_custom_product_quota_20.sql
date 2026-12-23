-- Raise the custom product quota to the 20 slots firestore.rules allows (#2280).
DROP TRIGGER IF EXISTS enforce_custom_product_user_limit;
CREATE TRIGGER IF NOT EXISTS enforce_custom_product_user_limit
BEFORE INSERT ON custom_products
WHEN NOT EXISTS (SELECT 1 FROM custom_products WHERE user_id = NEW.user_id AND product_id = NEW.product_id)
  AND NEW.migration_import = 0
  -- Imported products stay available without consuming the quota for new products.
  AND (SELECT COUNT(*) FROM custom_products WHERE user_id = NEW.user_id AND migration_import = 0) >= 20
BEGIN
  SELECT RAISE(ABORT, 'custom_product_quota_reached');
END;
