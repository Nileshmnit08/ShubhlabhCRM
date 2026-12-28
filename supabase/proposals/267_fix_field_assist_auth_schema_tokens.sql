-- 267_fix_field_assist_auth_schema_tokens.sql
-- Fixes Supabase GoTrue 500 "Database error querying schema" during signInWithPassword
-- (observed on rajputashok0466@gmail.com in Field Assist).
-- Root cause: GoTrue expects '' (empty string) instead of NULL in auth.users token columns.

BEGIN;

UPDATE auth.users
SET
  confirmation_token = COALESCE(confirmation_token, ''),
  recovery_token = COALESCE(recovery_token, ''),
  email_change_token_new = COALESCE(email_change_token_new, ''),
  email_change = COALESCE(email_change, ''),
  email_change_token_current = COALESCE(email_change_token_current, ''),
  phone_change = COALESCE(phone_change, ''),
  phone_change_token = COALESCE(phone_change_token, ''),
  reauthentication_token = COALESCE(reauthentication_token, '')
WHERE
  confirmation_token IS NULL
  OR recovery_token IS NULL
  OR email_change_token_new IS NULL
  OR email_change IS NULL
  OR email_change_token_current IS NULL
  OR phone_change IS NULL
  OR phone_change_token IS NULL
  OR reauthentication_token IS NULL;

-- Verify the target Field Assist user also has an active non-Admin profile in public.app_users
SELECT u.id, u.email, a.role, a.is_active
FROM auth.users u
LEFT JOIN public.app_users a ON a.id = u.id
WHERE lower(u.email) = 'rajputashok0466@gmail.com';

COMMIT;
