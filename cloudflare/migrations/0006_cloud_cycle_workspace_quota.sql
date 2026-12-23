-- Per-workspace cloud-cycle caps. A cycle with no metadata workspaceId is legacy Severe.
-- Keep the caps in step with CLOUD_CYCLE_QUOTA_BY_WORKSPACE in server/cloud-cycle-quota.js (all 100 today).
DROP TRIGGER IF EXISTS enforce_cloud_cycle_user_limit;
CREATE TRIGGER IF NOT EXISTS enforce_cloud_cycle_user_limit
BEFORE INSERT ON cloud_cycles
WHEN NOT EXISTS (SELECT 1 FROM cloud_cycles WHERE user_id = NEW.user_id AND id = NEW.id)
  AND NEW.migration_import = 0
  -- Imported history stays available without consuming the quota for new cycles.
  AND (SELECT COUNT(*) FROM cloud_cycles WHERE user_id = NEW.user_id AND migration_import = 0
    AND COALESCE(json_extract(metadata_json, '$.workspaceId'), 'severe')
      = COALESCE(json_extract(NEW.metadata_json, '$.workspaceId'), 'severe')) >= 100
BEGIN
  SELECT RAISE(ABORT, 'cloud_cycle_quota_reached');
END;
