-- Admin-disabled links are unavailable to viewers and do not count toward the active-link cap.
DROP TRIGGER IF EXISTS enforce_share_link_active_limit;
CREATE TRIGGER enforce_share_link_active_limit
BEFORE INSERT ON share_links
WHEN (SELECT COUNT(*) FROM share_links
  WHERE user_id = NEW.user_id AND disabled_at IS NULL AND expires_at > NEW.created_at) >= 3
BEGIN
  SELECT RAISE(ABORT, 'share_link_quota_reached');
END;
