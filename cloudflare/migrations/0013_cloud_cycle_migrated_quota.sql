-- Migrated cloud cycles count toward the new-write cap (#2537).
-- Only the snapshot import is exempt (NEW.migration_import = 1), so an account
-- above the cap keeps every migrated record and can still update, rename and
-- delete them, but cannot create a new cycle in that workspace until it is
-- below the cap. Keep the caps in step with CLOUD_CYCLE_QUOTA_BY_WORKSPACE in
-- server/cloud-cycle-quota.js (all 100 today).
-- Safe in either deploy order: the Worker and this trigger both count migrated
-- rows, so whichever lands first only blocks saves the other would also block.
DROP TRIGGER IF EXISTS enforce_cloud_cycle_user_limit;
CREATE TRIGGER IF NOT EXISTS enforce_cloud_cycle_user_limit
BEFORE INSERT ON cloud_cycles
WHEN NOT EXISTS (SELECT 1 FROM cloud_cycles WHERE user_id = NEW.user_id AND id = NEW.id)
  AND NEW.migration_import = 0
  AND (SELECT COUNT(*) FROM cloud_cycles WHERE user_id = NEW.user_id
    AND COALESCE(json_extract(metadata_json, '$.workspaceId'), 'severe')
      = COALESCE(json_extract(NEW.metadata_json, '$.workspaceId'), 'severe')) >= 100
BEGIN
  SELECT RAISE(ABORT, 'cloud_cycle_quota_reached');
END;
