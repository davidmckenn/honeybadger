-- HONEYBADGER Stage 72K staging synthetic behavior and catalog checks
-- Updated to match the verified 25-table / 5-function production schema
-- DRAFT ONLY. Run ONLY after a separately approved staging migration.
-- Synthetic data only. The final ROLLBACK is mandatory; never remove it.
-- This file does not test two-session concurrency (that requires separate sessions).
BEGIN;

DO $test$
DECLARE
  v_table_count integer;
  v_function_count integer;
  v_bad_rls integer;
  v_policy_count integer;
  v_non_invoker_count integer;
  v_name text;
  v_applicant uuid;
  v_applicant_paused uuid;
  v_applicant_no_consent uuid;
  v_applicant_mismatch uuid;
  v_applicant_expired uuid;
  v_applicant_auto uuid;
  v_applicant_unpublished uuid;
  v_source uuid;
  v_opportunity uuid;
  v_expired_opportunity uuid;
  v_unpublished_opportunity uuid;
  v_auto_second_opportunity uuid;
  v_application uuid;
  v_paused_application uuid;
  v_no_consent_application uuid;
  v_mismatch_application uuid;
  v_expired_application uuid;
  v_unpublished_application uuid;
  v_auto_application uuid;
  v_auto_second_application uuid;
  v_outbox_key text;
  v_token_applicant uuid;
  v_result text;
  v_hash text := repeat('a',64);
  v_admin_email text;
BEGIN
  SELECT count(*) INTO v_table_count
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'hb2_%';
  IF v_table_count <> 25 THEN
    RAISE EXCEPTION 'Expected exactly 25 hb2 tables; found %', v_table_count;
  END IF;

  SELECT count(*) INTO v_function_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname IN (
     'hb2_increment_rate_limit','hb2_consume_login_token',
     'hb2_consume_admin_login_token',
     'hb2_claim_send_slot','hb2_cleanup_expired_artifacts'
   );
  IF v_function_count <> 5 THEN
    RAISE EXCEPTION 'Expected exactly 5 HB2 functions; found %', v_function_count;
  END IF;

  SELECT count(*) INTO v_bad_rls
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'hb2_%'
     AND c.relrowsecurity IS NOT TRUE;
  IF v_bad_rls <> 0 THEN
    RAISE EXCEPTION 'RLS is not enabled on % HB2 tables', v_bad_rls;
  END IF;

  SELECT count(*) INTO v_policy_count
    FROM pg_policies
   WHERE schemaname='public' AND tablename LIKE 'hb2_%';
  IF v_policy_count <> 0 THEN
    RAISE EXCEPTION 'Expected no HB2 RLS policies; found %', v_policy_count;
  END IF;

  SELECT count(*) INTO v_non_invoker_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public'
     AND p.proname IN ('hb2_increment_rate_limit','hb2_consume_login_token',
                       'hb2_claim_send_slot','hb2_cleanup_expired_artifacts')
     AND p.prosecdef IS TRUE;
  IF v_non_invoker_count <> 0 THEN
    RAISE EXCEPTION 'One or more HB2 functions are SECURITY DEFINER';
  END IF;

  -- Inspect explicit ACL entries as well as effective role privileges.
  IF EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
     WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'hb2_%'
       AND a.grantee=0
  ) THEN
    RAISE EXCEPTION 'PUBLIC has an explicit HB2 table ACL entry';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
     WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'hb2_%'
       AND a.grantee NOT IN (
         c.relowner,
         (SELECT oid FROM pg_roles WHERE rolname='service_role')
       )
  ) THEN
    RAISE EXCEPTION 'Unexpected direct grantee found on an HB2 table';
  END IF;

  FOR v_name IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'hb2_%'
  LOOP
    IF has_table_privilege('anon', format('public.%I',v_name), 'SELECT')
       OR has_table_privilege('authenticated', format('public.%I',v_name), 'SELECT')
       OR has_table_privilege('anon', format('public.%I',v_name), 'INSERT')
       OR has_table_privilege('authenticated', format('public.%I',v_name), 'INSERT')
       OR has_table_privilege('anon', format('public.%I',v_name), 'UPDATE')
       OR has_table_privilege('authenticated', format('public.%I',v_name), 'UPDATE')
       OR has_table_privilege('anon', format('public.%I',v_name), 'DELETE')
       OR has_table_privilege('authenticated', format('public.%I',v_name), 'DELETE')
       OR has_table_privilege('anon', format('public.%I',v_name), 'TRUNCATE')
       OR has_table_privilege('authenticated', format('public.%I',v_name), 'TRUNCATE')
       OR has_table_privilege('anon', format('public.%I',v_name), 'REFERENCES')
       OR has_table_privilege('authenticated', format('public.%I',v_name), 'REFERENCES')
       OR has_table_privilege('anon', format('public.%I',v_name), 'TRIGGER')
       OR has_table_privilege('authenticated', format('public.%I',v_name), 'TRIGGER') THEN
      RAISE EXCEPTION 'Client role unexpectedly has table access: %', v_name;
    END IF;
    IF NOT has_table_privilege('service_role', format('public.%I',v_name), 'SELECT')
       OR NOT has_table_privilege('service_role', format('public.%I',v_name), 'INSERT')
       OR NOT has_table_privilege('service_role', format('public.%I',v_name), 'UPDATE')
       OR NOT has_table_privilege('service_role', format('public.%I',v_name), 'DELETE')
       OR NOT has_table_privilege('service_role', format('public.%I',v_name), 'TRUNCATE')
       OR NOT has_table_privilege('service_role', format('public.%I',v_name), 'REFERENCES')
       OR NOT has_table_privilege('service_role', format('public.%I',v_name), 'TRIGGER') THEN
      RAISE EXCEPTION 'service_role is missing expected table privileges: %', v_name;
    END IF;
  END LOOP;

  -- PUBLIC must not have explicit EXECUTE ACLs; only owner and service_role
  -- may appear as direct grantees for the four HB2 functions.
  IF EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
     WHERE n.nspname='public'
       AND p.proname IN ('hb2_increment_rate_limit','hb2_consume_login_token',
                         'hb2_claim_send_slot','hb2_cleanup_expired_artifacts')
       AND a.grantee=0
  ) THEN
    RAISE EXCEPTION 'PUBLIC has an explicit HB2 function ACL entry';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace
      CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
     WHERE n.nspname='public'
       AND p.proname IN ('hb2_increment_rate_limit','hb2_consume_login_token',
                         'hb2_claim_send_slot','hb2_cleanup_expired_artifacts')
       AND a.grantee NOT IN (
         p.proowner,
         (SELECT oid FROM pg_roles WHERE rolname='service_role')
       )
  ) THEN
    RAISE EXCEPTION 'Unexpected direct grantee found on an HB2 function';
  END IF;

  -- Check EXECUTE privileges for all four functions, not only one representative.
  IF has_function_privilege('anon','public.hb2_increment_rate_limit(text,text,timestamp with time zone)','EXECUTE')
     OR has_function_privilege('authenticated','public.hb2_increment_rate_limit(text,text,timestamp with time zone)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.hb2_increment_rate_limit(text,text,timestamp with time zone)','EXECUTE')
     OR has_function_privilege('anon','public.hb2_consume_login_token(text)','EXECUTE')
     OR has_function_privilege('authenticated','public.hb2_consume_login_token(text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.hb2_consume_login_token(text)','EXECUTE')
     OR has_function_privilege('anon','public.hb2_consume_admin_login_token(text)','EXECUTE')
     OR has_function_privilege('authenticated','public.hb2_consume_admin_login_token(text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.hb2_consume_admin_login_token(text)','EXECUTE')
     OR has_function_privilege('anon','public.hb2_claim_send_slot(uuid,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.hb2_claim_send_slot(uuid,text)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.hb2_claim_send_slot(uuid,text)','EXECUTE')
     OR has_function_privilege('anon','public.hb2_cleanup_expired_artifacts()','EXECUTE')
     OR has_function_privilege('authenticated','public.hb2_cleanup_expired_artifacts()','EXECUTE')
     OR NOT has_function_privilege('service_role','public.hb2_cleanup_expired_artifacts()','EXECUTE') THEN
    RAISE EXCEPTION 'One or more HB2 function EXECUTE grants are incorrect';
  END IF;

  -- Test the fifth production function: admin password token is single-use.
  INSERT INTO public.hb2_admin_allowlist(email_normalized,is_active)
  VALUES ('hb2-test-admin@example.invalid',true);
  INSERT INTO public.hb2_admin_login_tokens(email_normalized,token_hash)
  VALUES ('hb2-test-admin@example.invalid',repeat('d',64));
  v_admin_email := public.hb2_consume_admin_login_token(repeat('d',64));
  IF v_admin_email IS DISTINCT FROM 'hb2-test-admin@example.invalid' THEN
    RAISE EXCEPTION 'Valid admin login token did not return normalized email';
  END IF;
  IF public.hb2_consume_admin_login_token(repeat('d',64)) IS NOT NULL THEN
    RAISE EXCEPTION 'Admin login token was consumed more than once';
  END IF;

  -- Test setting is created/updated inside this transaction only.
  INSERT INTO public.hb2_settings(key,value,description)
  VALUES ('global_daily_send_cap','0'::jsonb,'Synthetic test setting')
  ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value;

  INSERT INTO public.hb2_applicants(email_normalized,full_name)
  VALUES ('hb2-test-main@example.invalid','Synthetic Test Applicant')
  RETURNING id INTO v_applicant;

  INSERT INTO public.hb2_login_tokens(applicant_id,token_hash)
  VALUES (v_applicant,repeat('c',64));
  v_token_applicant := public.hb2_consume_login_token(repeat('c',64));
  IF v_token_applicant IS DISTINCT FROM v_applicant THEN
    RAISE EXCEPTION 'Valid login token did not return applicant UUID';
  END IF;
  IF public.hb2_consume_login_token(repeat('c',64)) IS NOT NULL THEN
    RAISE EXCEPTION 'Login token was consumed more than once';
  END IF;

  -- Expired and invalidated tokens must not be consumed.
  INSERT INTO public.hb2_login_tokens(
    applicant_id,token_hash,created_at,expires_at
  ) VALUES (
    v_applicant,repeat('f',64),now()-interval '8 days',
    now()-interval '8 days'+interval '10 minutes'
  );
  IF public.hb2_consume_login_token(repeat('f',64)) IS NOT NULL THEN
    RAISE EXCEPTION 'Expired login token was consumed';
  END IF;

  INSERT INTO public.hb2_login_tokens(
    applicant_id,token_hash,invalidated_at
  ) VALUES (v_applicant,repeat('9',64),now());
  IF public.hb2_consume_login_token(repeat('9',64)) IS NOT NULL THEN
    RAISE EXCEPTION 'Invalidated login token was consumed';
  END IF;

  IF public.hb2_increment_rate_limit('test_scope',repeat('b',64),date_trunc('minute',now())) <> 1
     OR public.hb2_increment_rate_limit('test_scope',repeat('b',64),date_trunc('minute',now())) <> 2 THEN
    RAISE EXCEPTION 'Atomic rate-limit increment did not return 1 then 2';
  END IF;

  INSERT INTO public.hb2_sources(name,source_type,is_active)
  VALUES ('HB2 synthetic test source','manual',false) RETURNING id INTO v_source;
  INSERT INTO public.hb2_opportunities(source_id,title,organization,category,source_url,status)
  VALUES (v_source,'Synthetic Scholarship','Synthetic Test Org','scholarship',
          'https://example.invalid/synthetic-scholarship','published')
  RETURNING id INTO v_opportunity;

  INSERT INTO public.hb2_applications(
    applicant_id,opportunity_id,mode,status,content_hash,approval_status,approved_at,approved_content_hash
  ) VALUES (v_applicant,v_opportunity,'review_first','queued',v_hash,'approved',now(),v_hash)
  RETURNING id INTO v_application;
  v_outbox_key := 'hb2-test-main-key';
  INSERT INTO public.hb2_outbox(application_id,idempotency_key,recipient_email,subject,body_text,content_snapshot)
  VALUES (v_application,v_outbox_key,'synthetic@example.invalid','Synthetic only','Not sent','{}'::jsonb);

  v_result := public.hb2_claim_send_slot(v_application,v_outbox_key);
  IF v_result <> 'global_cap_zero' THEN
    RAISE EXCEPTION 'Global cap zero expected; got %', v_result;
  END IF;

  -- Missing and non-numeric cap settings must fail closed.
  DELETE FROM public.hb2_settings WHERE key='global_daily_send_cap';
  IF public.hb2_claim_send_slot(v_application,v_outbox_key) <> 'global_cap_zero' THEN
    RAISE EXCEPTION 'Missing global cap setting did not fail closed';
  END IF;
  INSERT INTO public.hb2_settings(key,value,description)
  VALUES ('global_daily_send_cap','0'::jsonb,'Synthetic test setting');
  UPDATE public.hb2_settings SET value='"not-a-number"'::jsonb
   WHERE key='global_daily_send_cap';
  IF public.hb2_claim_send_slot(v_application,v_outbox_key) <> 'global_cap_zero' THEN
    RAISE EXCEPTION 'Non-numeric global cap setting did not fail closed';
  END IF;
  UPDATE public.hb2_settings SET value='10'::jsonb WHERE key='global_daily_send_cap';
  UPDATE public.hb2_applicants
     SET ai_consent_at=now(), ai_consent_version='test-v1'
   WHERE id=v_applicant;
  INSERT INTO public.hb2_consents(applicant_id,consent_type,consent_version)
  VALUES (v_applicant,'ai_processing','test-v1');

  v_result := public.hb2_claim_send_slot(v_application,v_outbox_key);
  IF v_result <> 'claimed' THEN
    RAISE EXCEPTION 'Approved review-first claim expected claimed; got %', v_result;
  END IF;
  IF public.hb2_claim_send_slot(v_application,v_outbox_key) <> 'not_queued' THEN
    RAISE EXCEPTION 'Duplicate claim was not rejected';
  END IF;

  -- Applicant pause gate.
  INSERT INTO public.hb2_applicants(email_normalized,full_name,is_paused)
  VALUES ('hb2-test-paused@example.invalid','Synthetic Paused Applicant',true)
  RETURNING id INTO v_applicant_paused;
  INSERT INTO public.hb2_applications(applicant_id,opportunity_id,mode,status,content_hash,approval_status,approved_at,approved_content_hash)
  VALUES (v_applicant_paused,v_opportunity,'review_first','queued',v_hash,'approved',now(),v_hash)
  RETURNING id INTO v_paused_application;
  INSERT INTO public.hb2_outbox(application_id,idempotency_key,recipient_email,subject,body_text)
  VALUES (v_paused_application,'hb2-test-paused-key','synthetic@example.invalid','Synthetic','Not sent');
  IF public.hb2_claim_send_slot(v_paused_application,'hb2-test-paused-key') <> 'applicant_paused' THEN
    RAISE EXCEPTION 'Paused applicant gate did not block';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.hb2_application_events
     WHERE application_id=v_paused_application
       AND event_type='send_blocked'
       AND details->>'reason'='applicant_paused'
  ) THEN
    RAISE EXCEPTION 'Blocked claim did not record its send_blocked reason';
  END IF;

  -- Missing AI consent gate.
  INSERT INTO public.hb2_applicants(email_normalized,full_name)
  VALUES ('hb2-test-no-consent@example.invalid','Synthetic No Consent Applicant')
  RETURNING id INTO v_applicant_no_consent;
  INSERT INTO public.hb2_applications(applicant_id,opportunity_id,mode,status,content_hash,approval_status,approved_at,approved_content_hash)
  VALUES (v_applicant_no_consent,v_opportunity,'review_first','queued',v_hash,'approved',now(),v_hash)
  RETURNING id INTO v_no_consent_application;
  INSERT INTO public.hb2_outbox(application_id,idempotency_key,recipient_email,subject,body_text)
  VALUES (v_no_consent_application,'hb2-test-no-consent-key','synthetic@example.invalid','Synthetic','Not sent');
  IF public.hb2_claim_send_slot(v_no_consent_application,'hb2-test-no-consent-key') <> 'consent_missing' THEN
    RAISE EXCEPTION 'Missing AI consent gate did not block';
  END IF;

  -- Review-first approval hash mismatch gate (approval status itself is constrained).
  INSERT INTO public.hb2_applicants(email_normalized,full_name,ai_consent_at,ai_consent_version)
  VALUES ('hb2-test-mismatch@example.invalid','Synthetic Mismatch Applicant',now(),'test-v1')
  RETURNING id INTO v_applicant_mismatch;
  INSERT INTO public.hb2_consents(applicant_id,consent_type,consent_version)
  VALUES (v_applicant_mismatch,'ai_processing','test-v1');
  INSERT INTO public.hb2_applications(applicant_id,opportunity_id,mode,status,content_hash,approval_status,approved_at,approved_content_hash)
  VALUES (v_applicant_mismatch,v_opportunity,'review_first','queued',repeat('d',64),'approved',now(),repeat('e',64))
  RETURNING id INTO v_mismatch_application;
  INSERT INTO public.hb2_outbox(application_id,idempotency_key,recipient_email,subject,body_text)
  VALUES (v_mismatch_application,'hb2-test-mismatch-key','synthetic@example.invalid','Synthetic','Not sent');
  IF public.hb2_claim_send_slot(v_mismatch_application,'hb2-test-mismatch-key') <> 'approval_missing' THEN
    RAISE EXCEPTION 'Approval content-hash mismatch gate did not block';
  END IF;

  -- Opportunity expiry gate.
  INSERT INTO public.hb2_opportunities(source_id,title,organization,category,source_url,status,deadline_at)
  VALUES (v_source,'Expired Synthetic Scholarship','Synthetic Test Org','scholarship',
          'https://example.invalid/expired-synthetic','published',now()-interval '1 day')
  RETURNING id INTO v_expired_opportunity;
  INSERT INTO public.hb2_applicants(email_normalized,full_name,ai_consent_at,ai_consent_version)
  VALUES ('hb2-test-expired@example.invalid','Synthetic Expired Opportunity Applicant',now(),'test-v1')
  RETURNING id INTO v_applicant_expired;
  INSERT INTO public.hb2_consents(applicant_id,consent_type,consent_version)
  VALUES (v_applicant_expired,'ai_processing','test-v1');
  INSERT INTO public.hb2_applications(applicant_id,opportunity_id,mode,status,content_hash,approval_status,approved_at,approved_content_hash)
  VALUES (v_applicant_expired,v_expired_opportunity,'review_first','queued',v_hash,'approved',now(),v_hash)
  RETURNING id INTO v_expired_application;
  INSERT INTO public.hb2_outbox(application_id,idempotency_key,recipient_email,subject,body_text)
  VALUES (v_expired_application,'hb2-test-expired-key','synthetic@example.invalid','Synthetic','Not sent');
  IF public.hb2_claim_send_slot(v_expired_application,'hb2-test-expired-key') <> 'opportunity_expired' THEN
    RAISE EXCEPTION 'Expired opportunity gate did not block';
  END IF;

  -- Unpublished opportunity gate (separate from an expired published opportunity).
  INSERT INTO public.hb2_opportunities(source_id,title,organization,category,source_url,status)
  VALUES (v_source,'Unpublished Synthetic Scholarship','Synthetic Test Org','scholarship',
          'https://example.invalid/unpublished-synthetic','draft')
  RETURNING id INTO v_unpublished_opportunity;
  INSERT INTO public.hb2_applicants(email_normalized,full_name,ai_consent_at,ai_consent_version)
  VALUES ('hb2-test-unpublished@example.invalid','Synthetic Unpublished Opportunity Applicant',now(),'test-v1')
  RETURNING id INTO v_applicant_unpublished;
  INSERT INTO public.hb2_consents(applicant_id,consent_type,consent_version)
  VALUES (v_applicant_unpublished,'ai_processing','test-v1');
  INSERT INTO public.hb2_applications(applicant_id,opportunity_id,mode,status,content_hash,approval_status,approved_at,approved_content_hash)
  VALUES (v_applicant_unpublished,v_unpublished_opportunity,'review_first','queued',v_hash,'approved',now(),v_hash)
  RETURNING id INTO v_unpublished_application;
  INSERT INTO public.hb2_outbox(application_id,idempotency_key,recipient_email,subject,body_text)
  VALUES (v_unpublished_application,'hb2-test-unpublished-key','synthetic@example.invalid','Synthetic','Not sent');
  IF public.hb2_claim_send_slot(v_unpublished_application,'hb2-test-unpublished-key') <> 'opportunity_expired' THEN
    RAISE EXCEPTION 'Unpublished opportunity gate did not block';
  END IF;

  -- Full automation authorization gate.
  INSERT INTO public.hb2_applicants(email_normalized,full_name,ai_consent_at,ai_consent_version)
  VALUES ('hb2-test-auto-unauthorized@example.invalid','Synthetic Automation Applicant',now(),'test-v1')
  RETURNING id INTO v_applicant_auto;
  INSERT INTO public.hb2_consents(applicant_id,consent_type,consent_version)
  VALUES (v_applicant_auto,'ai_processing','test-v1');
  INSERT INTO public.hb2_applications(applicant_id,opportunity_id,mode,status,content_hash,approval_status)
  VALUES (v_applicant_auto,v_opportunity,'full_automation','queued',v_hash,'pending')
  RETURNING id INTO v_auto_application;
  INSERT INTO public.hb2_outbox(application_id,idempotency_key,recipient_email,subject,body_text)
  VALUES (v_auto_application,'hb2-test-auto-key','synthetic@example.invalid','Synthetic','Not sent');
  IF public.hb2_claim_send_slot(v_auto_application,'hb2-test-auto-key') <> 'full_automation_not_authorized' THEN
    RAISE EXCEPTION 'Missing full-automation authorization did not block';
  END IF;

  -- Full-automation daily limit counts only full-automation claims.
  UPDATE public.hb2_applicants
     SET application_mode='full_automation',
         full_automation_authorized_at=now(),
         daily_send_limit=1
   WHERE id=v_applicant_auto;
  INSERT INTO public.hb2_consents(applicant_id,consent_type,consent_version)
  VALUES (v_applicant_auto,'full_automation','test-v1');
  -- The failed authorization attempt left the first outbox pending; it can now be claimed.
  IF public.hb2_claim_send_slot(v_auto_application,'hb2-test-auto-key') <> 'claimed' THEN
    RAISE EXCEPTION 'Authorized full-automation claim did not succeed';
  END IF;
  -- Use a different opportunity because the active-application unique index
  -- correctly prevents a second active application for the same opportunity.
  INSERT INTO public.hb2_opportunities(source_id,title,organization,category,source_url,status)
  VALUES (v_source,'Second Synthetic Scholarship','Synthetic Test Org','scholarship',
          'https://example.invalid/second-synthetic','published')
  RETURNING id INTO v_auto_second_opportunity;
  INSERT INTO public.hb2_applications(applicant_id,opportunity_id,mode,status,content_hash,approval_status)
  VALUES (v_applicant_auto,v_auto_second_opportunity,'full_automation','queued',v_hash,'pending')
  RETURNING id INTO v_auto_second_application;
  INSERT INTO public.hb2_outbox(application_id,idempotency_key,recipient_email,subject,body_text)
  VALUES (v_auto_second_application,'hb2-test-auto-second-key','synthetic@example.invalid','Synthetic','Not sent');
  IF public.hb2_claim_send_slot(v_auto_second_application,'hb2-test-auto-second-key') <> 'daily_limit_reached' THEN
    RAISE EXCEPTION 'Full-automation daily limit did not block the second claim';
  END IF;
END;
$test$;

-- No external email, API call, or real applicant action is performed by this SQL.
ROLLBACK;
