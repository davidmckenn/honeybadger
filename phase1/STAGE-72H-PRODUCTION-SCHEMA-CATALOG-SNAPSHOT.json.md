# HONEYBADGER production schema-only catalog snapshot

- Captured: 2026-12-21
- Project: `htlvdvqjaikgwtdfznoj` (production)
- Method: read-only PostgreSQL catalog queries through Supabase MCP.
- Scope: HB2 object definitions and privilege metadata only. No applicant rows, credentials, secret values, or business records were queried.
- **NON-EXECUTABLE AUDIT ARTIFACT.** Not an original migration, deployable SQL, or authorization to modify staging/production.
- PostgreSQL: 17.11

## Verified counts

```json
{
  "tables": 25,
  "columns": 286,
  "constraints": 181,
  "indexes": 74,
  "functions": 5,
  "policies": 0,
  "triggers": 0,
  "sequences": 0
}
```

## Full catalog snapshot

```json
{
  "tables": [
    {
      "rls": true,
      "name": "hb2_admin_allowlist",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "email_normalized",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "is_active",
          "type": "boolean",
          "default": "true",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_by",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "display_name",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "avatar_url",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "use_email_photo",
          "type": "boolean",
          "default": "true",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "password_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "password_salt",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "password_updated_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_admin_login_tokens",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "email_normalized",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "token_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "purpose",
          "type": "text",
          "default": "'admin_set_password'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "expires_at",
          "type": "timestamp with time zone",
          "default": "(now() + '00:10:00'::interval)",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "consumed_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "invalidated_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "requested_ip_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_admin_sessions",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "admin_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "session_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "expires_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "last_seen_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "revoked_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "ip_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_applicant_documents",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "applicant_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "application_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "document_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "original_filename",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "storage_bucket",
          "type": "text",
          "default": "'hb2-private-documents'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "storage_path",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "mime_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "size_bytes",
          "type": "bigint",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "content_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "upload_status",
          "type": "text",
          "default": "'stored'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_applicant_sessions",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "applicant_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "session_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "expires_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "last_seen_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "revoked_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "ip_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_applicants",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "email_normalized",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "full_name",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "phone",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "country_code",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "email_verified_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "is_paused",
          "type": "boolean",
          "default": "false",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "paused_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "paused_reason",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "application_mode",
          "type": "text",
          "default": "'review_first'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "daily_send_limit",
          "type": "integer",
          "default": "3",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "ai_consent_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "ai_consent_version",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "full_automation_authorized_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "deleted_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "avatar_url",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "use_email_photo",
          "type": "boolean",
          "default": "true",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "password_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "password_salt",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "password_updated_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_application_events",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "application_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "event_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "actor",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "details",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_applications",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "applicant_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "opportunity_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "mode",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "status",
          "type": "text",
          "default": "'draft'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "cover_letter_text",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "application_content",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "content_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "approval_status",
          "type": "text",
          "default": "'pending'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "approved_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "approved_content_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "queued_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "sent_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "outcome",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "outcome_recorded_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_audit_logs",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "actor_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "actor_id_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "action",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "target_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "target_id_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "details",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "ip_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_consents",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "applicant_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "consent_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "consent_version",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "granted_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "revoked_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "ip_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_evidence",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "run_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "opportunity_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "fact_key",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "fact_value",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "source_url",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "source_domain",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "quote",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "quote_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "retrieved_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "confidence",
          "type": "numeric",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "verdict",
          "type": "text",
          "default": "'pending'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "official_domain_match",
          "type": "boolean",
          "default": "false",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "extractor_version",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_follow_ups",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "application_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "due_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "kind",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "status",
          "type": "text",
          "default": "'scheduled'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "note",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "draft_text",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "sent_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_jobs",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "job_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "status",
          "type": "text",
          "default": "'queued'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "payload",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "priority",
          "type": "integer",
          "default": "100",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "run_after",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "attempts",
          "type": "integer",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "max_attempts",
          "type": "integer",
          "default": "5",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "locked_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "locked_by",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "last_error",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "dedupe_key",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_login_tokens",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "applicant_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "token_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "purpose",
          "type": "text",
          "default": "'set_password'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "expires_at",
          "type": "timestamp with time zone",
          "default": "(now() + '00:10:00'::interval)",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "consumed_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "invalidated_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "requested_ip_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_matches",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "applicant_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "opportunity_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "score",
          "type": "integer",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "reasons",
          "type": "jsonb",
          "default": "'[]'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "status",
          "type": "text",
          "default": "'new'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_memories",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "owner_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "owner_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "memory_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "key",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "value",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "confidence",
          "type": "numeric",
          "default": "1",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "source",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_notifications",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "applicant_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "kind",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "title",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "body",
          "type": "text",
          "default": "''::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "application_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "opportunity_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "read_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "emailed_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_opportunities",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "source_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "title",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "organization",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "category",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "country_code",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "location_text",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "is_remote",
          "type": "boolean",
          "default": "false",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "source_url",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "application_url",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "application_email",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "rewritten_summary",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "source_content_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "deadline_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "status",
          "type": "text",
          "default": "'draft'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "published_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "discovered_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "logo_url",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "eligibility",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "benefits",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "requirements",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "how_to_apply",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "funding_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "template_version",
          "type": "integer",
          "default": "1",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_outbox",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "application_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "idempotency_key",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "recipient_email",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "subject",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "body_text",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "body_html",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "content_snapshot",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "provider",
          "type": "text",
          "default": "'brevo'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "status",
          "type": "text",
          "default": "'pending'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "attempts",
          "type": "integer",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "max_attempts",
          "type": "integer",
          "default": "5",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "next_attempt_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "claimed_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "sent_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "last_error",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "provider_message_id",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_rate_limits",
      "columns": [
        {
          "name": "scope",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "key_hash",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "window_start",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "count",
          "type": "integer",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_research_runs",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "goal",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "status",
          "type": "text",
          "default": "'planning'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "request_source",
          "type": "text",
          "default": "'admin'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "plan",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "budget",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "model_calls",
          "type": "integer",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "fetch_count",
          "type": "integer",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "evidence_count",
          "type": "integer",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "draft_count",
          "type": "integer",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "cost_estimate_usd",
          "type": "numeric",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "error_message",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "started_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "finished_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_research_steps",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "run_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "step_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "status",
          "type": "text",
          "default": "'pending'::text",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "payload",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "result",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "attempts",
          "type": "integer",
          "default": "0",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "dedupe_key",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "error_message",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "started_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "finished_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_saved_opportunities",
      "columns": [
        {
          "name": "applicant_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "opportunity_id",
          "type": "uuid",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_settings",
      "columns": [
        {
          "name": "key",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "value",
          "type": "jsonb",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "description",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "updated_by",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    },
    {
      "rls": true,
      "name": "hb2_sources",
      "columns": [
        {
          "name": "id",
          "type": "uuid",
          "default": "gen_random_uuid()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "name",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "source_type",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "base_url",
          "type": "text",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "is_active",
          "type": "boolean",
          "default": "false",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "terms_reviewed_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "robots_reviewed_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "config",
          "type": "jsonb",
          "default": "'{}'::jsonb",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "last_checked_at",
          "type": "timestamp with time zone",
          "default": null,
          "identity": "",
          "not_null": false,
          "generated": ""
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "default": "now()",
          "identity": "",
          "not_null": true,
          "generated": ""
        }
      ],
      "force_rls": false
    }
  ],
  "indexes": [
    "CREATE UNIQUE INDEX hb2_admin_allowlist_pkey ON public.hb2_admin_allowlist USING btree (id)",
    "CREATE UNIQUE INDEX hb2_admin_allowlist_email_normalized_key ON public.hb2_admin_allowlist USING btree (email_normalized)",
    "CREATE UNIQUE INDEX hb2_admin_login_tokens_pkey ON public.hb2_admin_login_tokens USING btree (id)",
    "CREATE UNIQUE INDEX hb2_admin_login_tokens_token_hash_key ON public.hb2_admin_login_tokens USING btree (token_hash)",
    "CREATE INDEX hb2_admin_login_tokens_email_live_idx ON public.hb2_admin_login_tokens USING btree (email_normalized) WHERE ((consumed_at IS NULL) AND (invalidated_at IS NULL))",
    "CREATE INDEX hb2_admin_login_tokens_expires_idx ON public.hb2_admin_login_tokens USING btree (expires_at)",
    "CREATE UNIQUE INDEX hb2_admin_sessions_pkey ON public.hb2_admin_sessions USING btree (id)",
    "CREATE UNIQUE INDEX hb2_admin_sessions_session_hash_key ON public.hb2_admin_sessions USING btree (session_hash)",
    "CREATE INDEX hb2_admin_sessions_admin_idx ON public.hb2_admin_sessions USING btree (admin_id)",
    "CREATE UNIQUE INDEX hb2_applicant_documents_pkey ON public.hb2_applicant_documents USING btree (id)",
    "CREATE UNIQUE INDEX hb2_applicant_documents_storage_path_key ON public.hb2_applicant_documents USING btree (storage_path)",
    "CREATE INDEX hb2_documents_applicant_idx ON public.hb2_applicant_documents USING btree (applicant_id)",
    "CREATE UNIQUE INDEX hb2_documents_applicant_hash_unique_idx ON public.hb2_applicant_documents USING btree (applicant_id, content_hash) WHERE (content_hash IS NOT NULL)",
    "CREATE UNIQUE INDEX hb2_applicant_sessions_pkey ON public.hb2_applicant_sessions USING btree (id)",
    "CREATE UNIQUE INDEX hb2_applicant_sessions_session_hash_key ON public.hb2_applicant_sessions USING btree (session_hash)",
    "CREATE INDEX hb2_applicant_sessions_applicant_idx ON public.hb2_applicant_sessions USING btree (applicant_id)",
    "CREATE UNIQUE INDEX hb2_applicants_pkey ON public.hb2_applicants USING btree (id)",
    "CREATE UNIQUE INDEX hb2_applicants_email_normalized_key ON public.hb2_applicants USING btree (email_normalized)",
    "CREATE UNIQUE INDEX hb2_application_events_pkey ON public.hb2_application_events USING btree (id)",
    "CREATE INDEX hb2_application_events_application_created_idx ON public.hb2_application_events USING btree (application_id, created_at)",
    "CREATE UNIQUE INDEX hb2_applications_pkey ON public.hb2_applications USING btree (id)",
    "CREATE UNIQUE INDEX hb2_applications_id_applicant_unique ON public.hb2_applications USING btree (id, applicant_id)",
    "CREATE UNIQUE INDEX hb2_applications_active_unique_idx ON public.hb2_applications USING btree (applicant_id, opportunity_id) WHERE (status = ANY (ARRAY['draft'::text, 'awaiting_approval'::text, 'approved'::text, 'queued'::text, 'sending'::text]))",
    "CREATE UNIQUE INDEX hb2_audit_logs_pkey ON public.hb2_audit_logs USING btree (id)",
    "CREATE INDEX hb2_audit_logs_created_idx ON public.hb2_audit_logs USING btree (created_at DESC)",
    "CREATE INDEX hb2_audit_logs_action_created_idx ON public.hb2_audit_logs USING btree (action, created_at DESC)",
    "CREATE UNIQUE INDEX hb2_consents_pkey ON public.hb2_consents USING btree (id)",
    "CREATE UNIQUE INDEX hb2_consents_active_unique_idx ON public.hb2_consents USING btree (applicant_id, consent_type) WHERE (revoked_at IS NULL)",
    "CREATE INDEX hb2_consents_applicant_idx ON public.hb2_consents USING btree (applicant_id)",
    "CREATE UNIQUE INDEX hb2_evidence_pkey ON public.hb2_evidence USING btree (id)",
    "CREATE INDEX hb2_evidence_opportunity_fact_idx ON public.hb2_evidence USING btree (opportunity_id, fact_key, verdict)",
    "CREATE INDEX hb2_evidence_run_idx ON public.hb2_evidence USING btree (run_id)",
    "CREATE INDEX hb2_evidence_source_domain_idx ON public.hb2_evidence USING btree (source_domain)",
    "CREATE UNIQUE INDEX hb2_follow_ups_pkey ON public.hb2_follow_ups USING btree (id)",
    "CREATE INDEX hb2_follow_ups_status_due_idx ON public.hb2_follow_ups USING btree (status, due_at)",
    "CREATE INDEX hb2_follow_ups_application_idx ON public.hb2_follow_ups USING btree (application_id)",
    "CREATE UNIQUE INDEX hb2_jobs_pkey ON public.hb2_jobs USING btree (id)",
    "CREATE UNIQUE INDEX hb2_jobs_dedupe_active_unique_idx ON public.hb2_jobs USING btree (dedupe_key) WHERE ((status = ANY (ARRAY['queued'::text, 'running'::text])) AND (dedupe_key IS NOT NULL))",
    "CREATE INDEX hb2_jobs_claim_idx ON public.hb2_jobs USING btree (status, run_after, priority)",
    "CREATE INDEX hb2_jobs_running_locked_idx ON public.hb2_jobs USING btree (locked_at) WHERE (status = 'running'::text)",
    "CREATE UNIQUE INDEX hb2_login_tokens_pkey ON public.hb2_login_tokens USING btree (id)",
    "CREATE UNIQUE INDEX hb2_login_tokens_token_hash_key ON public.hb2_login_tokens USING btree (token_hash)",
    "CREATE INDEX hb2_login_tokens_applicant_created_idx ON public.hb2_login_tokens USING btree (applicant_id, created_at DESC)",
    "CREATE UNIQUE INDEX hb2_matches_pkey ON public.hb2_matches USING btree (id)",
    "CREATE UNIQUE INDEX hb2_matches_applicant_opportunity_unique ON public.hb2_matches USING btree (applicant_id, opportunity_id)",
    "CREATE INDEX hb2_matches_applicant_status_score_idx ON public.hb2_matches USING btree (applicant_id, status, score DESC)",
    "CREATE INDEX hb2_matches_opportunity_idx ON public.hb2_matches USING btree (opportunity_id)",
    "CREATE UNIQUE INDEX hb2_memories_pkey ON public.hb2_memories USING btree (id)",
    "CREATE UNIQUE INDEX hb2_memories_owner_key_unique ON public.hb2_memories USING btree (owner_type, owner_id, memory_type, key) NULLS NOT DISTINCT",
    "CREATE UNIQUE INDEX hb2_notifications_pkey ON public.hb2_notifications USING btree (id)",
    "CREATE INDEX hb2_notifications_applicant_read_created_idx ON public.hb2_notifications USING btree (applicant_id, read_at, created_at DESC)",
    "CREATE INDEX hb2_notifications_application_idx ON public.hb2_notifications USING btree (application_id)",
    "CREATE INDEX hb2_notifications_opportunity_idx ON public.hb2_notifications USING btree (opportunity_id)",
    "CREATE UNIQUE INDEX hb2_opportunities_pkey ON public.hb2_opportunities USING btree (id)",
    "CREATE UNIQUE INDEX hb2_opportunities_source_url_key ON public.hb2_opportunities USING btree (source_url)",
    "CREATE INDEX hb2_opportunities_search_idx ON public.hb2_opportunities USING gin (to_tsvector('english'::regconfig, ((((title || ' '::text) || organization) || ' '::text) || COALESCE(rewritten_summary, ''::text))))",
    "CREATE INDEX hb2_opportunities_status_deadline_idx ON public.hb2_opportunities USING btree (status, deadline_at)",
    "CREATE INDEX hb2_opportunities_category_status_idx ON public.hb2_opportunities USING btree (category, status)",
    "CREATE INDEX hb2_opportunities_source_idx ON public.hb2_opportunities USING btree (source_id)",
    "CREATE UNIQUE INDEX hb2_outbox_pkey ON public.hb2_outbox USING btree (id)",
    "CREATE UNIQUE INDEX hb2_outbox_application_id_key ON public.hb2_outbox USING btree (application_id)",
    "CREATE UNIQUE INDEX hb2_outbox_idempotency_key_key ON public.hb2_outbox USING btree (idempotency_key)",
    "CREATE INDEX hb2_outbox_retry_idx ON public.hb2_outbox USING btree (status, next_attempt_at) WHERE (status = ANY (ARRAY['pending'::text, 'failed'::text]))",
    "CREATE UNIQUE INDEX hb2_rate_limits_pkey ON public.hb2_rate_limits USING btree (scope, key_hash, window_start)",
    "CREATE UNIQUE INDEX hb2_research_runs_pkey ON public.hb2_research_runs USING btree (id)",
    "CREATE INDEX hb2_research_runs_status_created_idx ON public.hb2_research_runs USING btree (status, created_at DESC)",
    "CREATE UNIQUE INDEX hb2_research_steps_pkey ON public.hb2_research_steps USING btree (id)",
    "CREATE UNIQUE INDEX hb2_research_steps_run_dedupe_unique_idx ON public.hb2_research_steps USING btree (run_id, dedupe_key) WHERE (dedupe_key IS NOT NULL)",
    "CREATE INDEX hb2_research_steps_run_status_idx ON public.hb2_research_steps USING btree (run_id, status)",
    "CREATE UNIQUE INDEX hb2_saved_opportunities_pkey ON public.hb2_saved_opportunities USING btree (applicant_id, opportunity_id)",
    "CREATE INDEX hb2_saved_opportunities_opportunity_idx ON public.hb2_saved_opportunities USING btree (opportunity_id)",
    "CREATE UNIQUE INDEX hb2_settings_pkey ON public.hb2_settings USING btree (key)",
    "CREATE UNIQUE INDEX hb2_sources_pkey ON public.hb2_sources USING btree (id)",
    "CREATE UNIQUE INDEX hb2_sources_name_key ON public.hb2_sources USING btree (name)"
  ],
  "policies": null,
  "triggers": null,
  "functions": [
    {
      "config": [
        "search_path=pg_catalog, public"
      ],
      "signature": "hb2_claim_send_slot(uuid,text)",
      "definition": "CREATE OR REPLACE FUNCTION public.hb2_claim_send_slot(p_application_id uuid, p_idempotency_key text)\n RETURNS text\n LANGUAGE plpgsql\n SET search_path TO 'pg_catalog', 'public'\nAS $function$\nDECLARE\n    v_cap numeric := 0;\n    v_global_count bigint := 0;\n    v_daily_count bigint := 0;\n    v_app record;\n    v_reason text;\n    v_utc_day timestamptz;\nBEGIN\n    -- Serialize all claims through the global settings row.\n    SELECT\n        CASE\n            WHEN jsonb_typeof(value) = 'number'\n            THEN (value #>> '{}')::numeric\n            ELSE 0\n        END\n      INTO v_cap\n      FROM public.hb2_settings\n     WHERE key = 'global_daily_send_cap'\n     FOR UPDATE;\n\n    IF NOT FOUND THEN\n        v_cap := 0;\n    END IF;\n\n    -- Lock the relevant records and locate the matching outbox item.\n    SELECT\n        a.id AS application_id,\n        a.applicant_id,\n        a.mode,\n        a.status AS application_status,\n        a.approval_status,\n        a.approved_content_hash,\n        a.content_hash,\n        ap.is_paused,\n        ap.deleted_at,\n        ap.full_automation_authorized_at,\n        ap.daily_send_limit,\n        ap.ai_consent_version,\n        o.status AS opportunity_status,\n        o.deadline_at,\n        ob.id AS outbox_id,\n        ob.status AS outbox_status,\n        ob.attempts,\n        ob.max_attempts\n    INTO v_app\n    FROM public.hb2_applications a\n    JOIN public.hb2_applicants ap ON ap.id = a.applicant_id\n    JOIN public.hb2_opportunities o ON o.id = a.opportunity_id\n    JOIN public.hb2_outbox ob\n      ON ob.application_id = a.id\n     AND ob.idempotency_key = p_idempotency_key\n    WHERE a.id = p_application_id\n    FOR UPDATE OF a, ap, ob;\n\n    IF NOT FOUND THEN\n        RETURN 'not_found';\n    END IF;\n\n    IF v_app.application_status <> 'queued'\n       OR v_app.outbox_status NOT IN ('pending', 'failed')\n       OR v_app.attempts >= v_app.max_attempts THEN\n        v_reason := 'not_queued';\n    END IF;\n\n    IF v_reason IS NULL AND v_cap <= 0 THEN\n        v_reason := 'global_cap_zero';\n    END IF;\n\n    v_utc_day :=\n        date_trunc('day', now() AT TIME ZONE 'utc') AT TIME ZONE 'utc';\n\n    IF v_reason IS NULL THEN\n        SELECT count(*)\n          INTO v_global_count\n          FROM public.hb2_outbox\n         WHERE claimed_at >= v_utc_day\n           AND status IN ('sending', 'sent');\n\n        IF v_global_count >= v_cap THEN\n            v_reason := 'global_cap_reached';\n        END IF;\n    END IF;\n\n    IF v_reason IS NULL\n       AND (v_app.is_paused OR v_app.deleted_at IS NOT NULL) THEN\n        v_reason := 'applicant_paused';\n    END IF;\n\n    IF v_reason IS NULL\n       AND NOT EXISTS (\n            SELECT 1\n              FROM public.hb2_consents c\n             WHERE c.applicant_id = v_app.applicant_id\n               AND c.consent_type = 'ai_processing'\n               AND c.revoked_at IS NULL\n               AND c.consent_version = v_app.ai_consent_version\n       ) THEN\n        v_reason := 'consent_missing';\n    END IF;\n\n    IF v_reason IS NULL AND v_app.mode = 'review_first' THEN\n        IF v_app.approval_status <> 'approved'\n           OR v_app.approved_content_hash IS DISTINCT FROM v_app.content_hash THEN\n            v_reason := 'approval_missing';\n        END IF;\n    END IF;\n\n    IF v_reason IS NULL AND v_app.mode = 'full_automation' THEN\n        IF v_app.full_automation_authorized_at IS NULL\n           OR NOT EXISTS (\n                SELECT 1\n                  FROM public.hb2_consents c\n                 WHERE c.applicant_id = v_app.applicant_id\n                   AND c.consent_type = 'full_automation'\n                   AND c.revoked_at IS NULL\n           ) THEN\n            v_reason := 'full_automation_not_authorized';\n        ELSE\n            SELECT count(*)\n              INTO v_daily_count\n              FROM public.hb2_outbox ob\n              JOIN public.hb2_applications a\n                ON a.id = ob.application_id\n             WHERE a.applicant_id = v_app.applicant_id\n               AND a.mode = 'full_automation'\n               AND ob.claimed_at >= v_utc_day\n               AND ob.status IN ('sending', 'sent');\n\n            IF v_daily_count >= v_app.daily_send_limit THEN\n                v_reason := 'daily_limit_reached';\n            END IF;\n        END IF;\n    END IF;\n\n    IF v_reason IS NULL\n       AND (\n           v_app.opportunity_status <> 'published'\n           OR v_app.deadline_at < now()\n       ) THEN\n        v_reason := 'opportunity_expired';\n    END IF;\n\n    IF v_reason IS NOT NULL THEN\n        INSERT INTO public.hb2_application_events (\n            application_id, event_type, actor, details\n        )\n        VALUES (\n            p_application_id,\n            'send_blocked',\n            'system',\n            jsonb_build_object('reason', v_reason)\n        );\n\n        RETURN v_reason;\n    END IF;\n\n    UPDATE public.hb2_outbox\n       SET status = 'sending',\n           claimed_at = now(),\n           attempts = attempts + 1,\n           updated_at = now()\n     WHERE id = v_app.outbox_id;\n\n    UPDATE public.hb2_applications\n       SET status = 'sending',\n           updated_at = now()\n     WHERE id = p_application_id;\n\n    INSERT INTO public.hb2_application_events (\n        application_id, event_type, actor, details\n    )\n    VALUES (\n        p_application_id,\n        'send_claimed',\n        'system',\n        jsonb_build_object('attempt', v_app.attempts + 1)\n    );\n\n    RETURN 'claimed';\nEND;\n$function$\n",
      "security_definer": false
    },
    {
      "config": [
        "search_path=pg_catalog, public"
      ],
      "signature": "hb2_cleanup_expired_artifacts()",
      "definition": "CREATE OR REPLACE FUNCTION public.hb2_cleanup_expired_artifacts()\n RETURNS integer\n LANGUAGE plpgsql\n SET search_path TO 'pg_catalog', 'public'\nAS $function$\nDECLARE\n    v_total integer := 0;\n    v_rows integer := 0;\nBEGIN\n    DELETE FROM public.hb2_login_tokens\n     WHERE expires_at < now() - interval '7 days';\n    GET DIAGNOSTICS v_rows = ROW_COUNT;\n    v_total := v_total + v_rows;\n\n    DELETE FROM public.hb2_admin_login_tokens\n     WHERE expires_at < now() - interval '7 days';\n    GET DIAGNOSTICS v_rows = ROW_COUNT;\n    v_total := v_total + v_rows;\n\n    DELETE FROM public.hb2_applicant_sessions\n     WHERE expires_at < now() - interval '7 days'\n        OR revoked_at < now() - interval '7 days';\n    GET DIAGNOSTICS v_rows = ROW_COUNT;\n    v_total := v_total + v_rows;\n\n    DELETE FROM public.hb2_admin_sessions\n     WHERE expires_at < now() - interval '7 days'\n        OR revoked_at < now() - interval '7 days';\n    GET DIAGNOSTICS v_rows = ROW_COUNT;\n    v_total := v_total + v_rows;\n\n    DELETE FROM public.hb2_rate_limits\n     WHERE window_start < now() - interval '2 days';\n    GET DIAGNOSTICS v_rows = ROW_COUNT;\n    v_total := v_total + v_rows;\n\n    -- Recover stale claims that still have attempts left: outbox back to\n    -- pending, application back to queued so it can be claimed again.\n    -- Both updates are counted in the returned total.\n    WITH stale AS (\n        UPDATE public.hb2_outbox\n           SET status = 'pending',\n               next_attempt_at = now(),\n               updated_at = now()\n         WHERE status = 'sending'\n           AND claimed_at < now() - interval '30 minutes'\n           AND attempts < max_attempts\n        RETURNING application_id\n    ),\n    reset_apps AS (\n        UPDATE public.hb2_applications a\n           SET status = 'queued',\n               updated_at = now()\n          FROM stale\n         WHERE a.id = stale.application_id\n           AND a.status = 'sending'\n        RETURNING a.id\n    )\n    SELECT (SELECT count(*) FROM stale)\n         + (SELECT count(*) FROM reset_apps)\n      INTO v_rows;\n    v_total := v_total + v_rows;\n\n    -- Stale claims that exhausted their attempts go terminal instead of\n    -- looping: outbox failed, application failed. Both updates counted.\n    WITH exhausted AS (\n        UPDATE public.hb2_outbox\n           SET status = 'failed',\n               last_error = coalesce(\n                   last_error, 'stale claim exhausted attempts'\n               ),\n               updated_at = now()\n         WHERE status = 'sending'\n           AND claimed_at < now() - interval '30 minutes'\n           AND attempts >= max_attempts\n        RETURNING application_id\n    ),\n    failed_apps AS (\n        UPDATE public.hb2_applications a\n           SET status = 'failed',\n               updated_at = now()\n          FROM exhausted\n         WHERE a.id = exhausted.application_id\n           AND a.status = 'sending'\n        RETURNING a.id\n    )\n    SELECT (SELECT count(*) FROM exhausted)\n         + (SELECT count(*) FROM failed_apps)\n      INTO v_rows;\n    v_total := v_total + v_rows;\n\n    RETURN v_total;\nEND;\n$function$\n",
      "security_definer": false
    },
    {
      "config": [
        "search_path=pg_catalog, public"
      ],
      "signature": "hb2_consume_admin_login_token(text)",
      "definition": "CREATE OR REPLACE FUNCTION public.hb2_consume_admin_login_token(p_token_hash text)\n RETURNS text\n LANGUAGE plpgsql\n SET search_path TO 'pg_catalog', 'public'\nAS $function$\nDECLARE\n    v_email text;\nBEGIN\n    UPDATE public.hb2_admin_login_tokens t\n       SET consumed_at = now()\n     WHERE t.token_hash = p_token_hash\n       AND t.purpose = 'admin_set_password'\n       AND t.consumed_at IS NULL\n       AND t.invalidated_at IS NULL\n       AND t.expires_at > now()\n       AND EXISTS (\n           SELECT 1\n             FROM public.hb2_admin_allowlist a\n            WHERE a.email_normalized = t.email_normalized\n              AND a.is_active\n       )\n    RETURNING t.email_normalized INTO v_email;\n\n    IF NOT FOUND THEN\n        RETURN NULL;\n    END IF;\n\n    RETURN v_email;\nEND;\n$function$\n",
      "security_definer": false
    },
    {
      "config": [
        "search_path=pg_catalog, public"
      ],
      "signature": "hb2_consume_login_token(text)",
      "definition": "CREATE OR REPLACE FUNCTION public.hb2_consume_login_token(p_token_hash text)\n RETURNS uuid\n LANGUAGE plpgsql\n SET search_path TO 'pg_catalog', 'public'\nAS $function$\nDECLARE\n    v_applicant_id uuid;\nBEGIN\n    UPDATE public.hb2_login_tokens\n       SET consumed_at = now()\n     WHERE token_hash = p_token_hash\n       AND purpose = 'set_password'\n       AND consumed_at IS NULL\n       AND invalidated_at IS NULL\n       AND expires_at > now()\n    RETURNING applicant_id INTO v_applicant_id;\n\n    IF NOT FOUND THEN\n        RETURN NULL;\n    END IF;\n\n    UPDATE public.hb2_applicants\n       SET email_verified_at = coalesce(email_verified_at, now()),\n           updated_at = now()\n     WHERE id = v_applicant_id;\n\n    RETURN v_applicant_id;\nEND;\n$function$\n",
      "security_definer": false
    },
    {
      "config": [
        "search_path=pg_catalog, public"
      ],
      "signature": "hb2_increment_rate_limit(text,text,timestamp with time zone)",
      "definition": "CREATE OR REPLACE FUNCTION public.hb2_increment_rate_limit(p_scope text, p_key_hash text, p_window_start timestamp with time zone)\n RETURNS integer\n LANGUAGE plpgsql\n SET search_path TO 'pg_catalog', 'public'\nAS $function$\nDECLARE\n    v_count integer;\nBEGIN\n    INSERT INTO public.hb2_rate_limits (\n        scope, key_hash, window_start, count, updated_at\n    )\n    VALUES (\n        p_scope, p_key_hash, p_window_start, 1, now()\n    )\n    ON CONFLICT (scope, key_hash, window_start)\n    DO UPDATE SET\n        count = public.hb2_rate_limits.count + 1,\n        updated_at = now()\n    RETURNING count INTO v_count;\n\n    RETURN v_count;\nEND;\n$function$\n",
      "security_definer": false
    }
  ],
  "sequences": null,
  "extensions": [
    "pg_stat_statements",
    "pgcrypto",
    "plpgsql",
    "supabase_vault",
    "uuid-ossp"
  ],
  "constraints": [
    {
      "name": "hb2_admin_allowlist_avatar_url_check",
      "type": "c",
      "table": "hb2_admin_allowlist",
      "validated": true,
      "definition": "CHECK (avatar_url IS NULL OR avatar_url ~ '^https://'::text AND length(avatar_url) <= 2048)"
    },
    {
      "name": "hb2_admin_allowlist_display_name_check",
      "type": "c",
      "table": "hb2_admin_allowlist",
      "validated": true,
      "definition": "CHECK (display_name IS NULL OR length(display_name) <= 120)"
    },
    {
      "name": "hb2_admin_allowlist_email_normalized_key",
      "type": "u",
      "table": "hb2_admin_allowlist",
      "validated": true,
      "definition": "UNIQUE (email_normalized)"
    },
    {
      "name": "hb2_admin_allowlist_pkey",
      "type": "p",
      "table": "hb2_admin_allowlist",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_admin_email_check",
      "type": "c",
      "table": "hb2_admin_allowlist",
      "validated": true,
      "definition": "CHECK (email_normalized = lower(email_normalized) AND POSITION(('@'::text) IN (email_normalized)) > 1)"
    },
    {
      "name": "hb2_admin_password_complete_check",
      "type": "c",
      "table": "hb2_admin_allowlist",
      "validated": true,
      "definition": "CHECK (password_hash IS NULL AND password_salt IS NULL AND password_updated_at IS NULL OR password_hash IS NOT NULL AND password_salt IS NOT NULL AND password_updated_at IS NOT NULL)"
    },
    {
      "name": "hb2_admin_password_hash_check",
      "type": "c",
      "table": "hb2_admin_allowlist",
      "validated": true,
      "definition": "CHECK (password_hash IS NULL OR password_hash ~ '^pbkdf2-sha256\\$[0-9]{4,7}\\$[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_admin_password_salt_check",
      "type": "c",
      "table": "hb2_admin_allowlist",
      "validated": true,
      "definition": "CHECK (password_salt IS NULL OR password_salt ~ '^[0-9a-f]{32,128}$'::text)"
    },
    {
      "name": "hb2_admin_login_token_email_check",
      "type": "c",
      "table": "hb2_admin_login_tokens",
      "validated": true,
      "definition": "CHECK (email_normalized = lower(email_normalized) AND POSITION(('@'::text) IN (email_normalized)) > 1 AND length(email_normalized) <= 254)"
    },
    {
      "name": "hb2_admin_login_token_expiry_check",
      "type": "c",
      "table": "hb2_admin_login_tokens",
      "validated": true,
      "definition": "CHECK (expires_at > created_at)"
    },
    {
      "name": "hb2_admin_login_token_hash_check",
      "type": "c",
      "table": "hb2_admin_login_tokens",
      "validated": true,
      "definition": "CHECK (token_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_admin_login_token_ip_hash_check",
      "type": "c",
      "table": "hb2_admin_login_tokens",
      "validated": true,
      "definition": "CHECK (requested_ip_hash IS NULL OR requested_ip_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_admin_login_token_lifecycle_check",
      "type": "c",
      "table": "hb2_admin_login_tokens",
      "validated": true,
      "definition": "CHECK (NOT (consumed_at IS NOT NULL AND invalidated_at IS NOT NULL))"
    },
    {
      "name": "hb2_admin_login_token_purpose_check",
      "type": "c",
      "table": "hb2_admin_login_tokens",
      "validated": true,
      "definition": "CHECK (purpose = 'admin_set_password'::text)"
    },
    {
      "name": "hb2_admin_login_tokens_pkey",
      "type": "p",
      "table": "hb2_admin_login_tokens",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_admin_login_tokens_token_hash_key",
      "type": "u",
      "table": "hb2_admin_login_tokens",
      "validated": true,
      "definition": "UNIQUE (token_hash)"
    },
    {
      "name": "hb2_admin_session_expiry_check",
      "type": "c",
      "table": "hb2_admin_sessions",
      "validated": true,
      "definition": "CHECK (expires_at > created_at)"
    },
    {
      "name": "hb2_admin_session_hash_check",
      "type": "c",
      "table": "hb2_admin_sessions",
      "validated": true,
      "definition": "CHECK (session_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_admin_session_ip_hash_check",
      "type": "c",
      "table": "hb2_admin_sessions",
      "validated": true,
      "definition": "CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_admin_sessions_admin_id_fkey",
      "type": "f",
      "table": "hb2_admin_sessions",
      "validated": true,
      "definition": "FOREIGN KEY (admin_id) REFERENCES hb2_admin_allowlist(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_admin_sessions_pkey",
      "type": "p",
      "table": "hb2_admin_sessions",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_admin_sessions_session_hash_key",
      "type": "u",
      "table": "hb2_admin_sessions",
      "validated": true,
      "definition": "UNIQUE (session_hash)"
    },
    {
      "name": "hb2_applicant_documents_applicant_id_fkey",
      "type": "f",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_applicant_documents_pkey",
      "type": "p",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_applicant_documents_storage_path_key",
      "type": "u",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "UNIQUE (storage_path)"
    },
    {
      "name": "hb2_documents_application_owner_fk",
      "type": "f",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "FOREIGN KEY (application_id, applicant_id) REFERENCES hb2_applications(id, applicant_id) ON DELETE RESTRICT"
    },
    {
      "name": "hb2_documents_bucket_check",
      "type": "c",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "CHECK (storage_bucket = 'hb2-private-documents'::text)"
    },
    {
      "name": "hb2_documents_hash_check",
      "type": "c",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_documents_mime_check",
      "type": "c",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "CHECK (mime_type = ANY (ARRAY['application/pdf'::text, 'application/msword'::text, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::text, 'image/jpeg'::text, 'image/png'::text]))"
    },
    {
      "name": "hb2_documents_size_check",
      "type": "c",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "CHECK (size_bytes > 0 AND size_bytes <= 20971520)"
    },
    {
      "name": "hb2_documents_status_check",
      "type": "c",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "CHECK (upload_status = ANY (ARRAY['stored'::text, 'rejected'::text, 'deleted'::text]))"
    },
    {
      "name": "hb2_documents_type_check",
      "type": "c",
      "table": "hb2_applicant_documents",
      "validated": true,
      "definition": "CHECK (document_type = ANY (ARRAY['cv'::text, 'cover_letter'::text, 'certificate'::text, 'transcript'::text, 'id_document'::text, 'other'::text]))"
    },
    {
      "name": "hb2_applicant_session_expiry_check",
      "type": "c",
      "table": "hb2_applicant_sessions",
      "validated": true,
      "definition": "CHECK (expires_at > created_at)"
    },
    {
      "name": "hb2_applicant_session_hash_check",
      "type": "c",
      "table": "hb2_applicant_sessions",
      "validated": true,
      "definition": "CHECK (session_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_applicant_session_ip_hash_check",
      "type": "c",
      "table": "hb2_applicant_sessions",
      "validated": true,
      "definition": "CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_applicant_sessions_applicant_id_fkey",
      "type": "f",
      "table": "hb2_applicant_sessions",
      "validated": true,
      "definition": "FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_applicant_sessions_pkey",
      "type": "p",
      "table": "hb2_applicant_sessions",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_applicant_sessions_session_hash_key",
      "type": "u",
      "table": "hb2_applicant_sessions",
      "validated": true,
      "definition": "UNIQUE (session_hash)"
    },
    {
      "name": "hb2_applicant_password_complete_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (password_hash IS NULL AND password_salt IS NULL AND password_updated_at IS NULL OR password_hash IS NOT NULL AND password_salt IS NOT NULL AND password_updated_at IS NOT NULL)"
    },
    {
      "name": "hb2_applicant_password_hash_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (password_hash IS NULL OR password_hash ~ '^pbkdf2-sha256\\$[0-9]{4,7}\\$[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_applicant_password_salt_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (password_salt IS NULL OR password_salt ~ '^[0-9a-f]{32,128}$'::text)"
    },
    {
      "name": "hb2_applicants_ai_consent_pair_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (ai_consent_at IS NULL AND ai_consent_version IS NULL OR ai_consent_at IS NOT NULL AND ai_consent_version IS NOT NULL)"
    },
    {
      "name": "hb2_applicants_avatar_url_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (avatar_url IS NULL OR avatar_url ~ '^https://'::text AND length(avatar_url) <= 2048)"
    },
    {
      "name": "hb2_applicants_country_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'::text)"
    },
    {
      "name": "hb2_applicants_daily_limit_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (daily_send_limit >= 1 AND daily_send_limit <= 10)"
    },
    {
      "name": "hb2_applicants_email_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (email_normalized = lower(email_normalized) AND POSITION(('@'::text) IN (email_normalized)) > 1)"
    },
    {
      "name": "hb2_applicants_email_normalized_key",
      "type": "u",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "UNIQUE (email_normalized)"
    },
    {
      "name": "hb2_applicants_full_auto_auth_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (application_mode <> 'full_automation'::text OR full_automation_authorized_at IS NOT NULL)"
    },
    {
      "name": "hb2_applicants_mode_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (application_mode = ANY (ARRAY['review_first'::text, 'full_automation'::text]))"
    },
    {
      "name": "hb2_applicants_name_check",
      "type": "c",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "CHECK (length(TRIM(BOTH FROM full_name)) > 0)"
    },
    {
      "name": "hb2_applicants_pkey",
      "type": "p",
      "table": "hb2_applicants",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_application_events_actor_check",
      "type": "c",
      "table": "hb2_application_events",
      "validated": true,
      "definition": "CHECK (actor = ANY (ARRAY['applicant'::text, 'admin'::text, 'system'::text]))"
    },
    {
      "name": "hb2_application_events_application_id_fkey",
      "type": "f",
      "table": "hb2_application_events",
      "validated": true,
      "definition": "FOREIGN KEY (application_id) REFERENCES hb2_applications(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_application_events_pkey",
      "type": "p",
      "table": "hb2_application_events",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_application_events_type_check",
      "type": "c",
      "table": "hb2_application_events",
      "validated": true,
      "definition": "CHECK (event_type = ANY (ARRAY['created'::text, 'content_updated'::text, 'approval_requested'::text, 'approved'::text, 'rejected'::text, 'queued'::text, 'send_claimed'::text, 'send_blocked'::text, 'sent'::text, 'send_failed'::text, 'expired'::text, 'withdrawn'::text]))"
    },
    {
      "name": "hb2_applications_applicant_id_fkey",
      "type": "f",
      "table": "hb2_applications",
      "validated": true,
      "definition": "FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_applications_approval_pair_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (approval_status <> 'approved'::text OR approved_at IS NOT NULL AND approved_content_hash IS NOT NULL)"
    },
    {
      "name": "hb2_applications_approval_status_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (approval_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'not_required'::text]))"
    },
    {
      "name": "hb2_applications_approved_hash_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (approved_content_hash IS NULL OR approved_content_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_applications_content_hash_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_applications_id_applicant_unique",
      "type": "u",
      "table": "hb2_applications",
      "validated": true,
      "definition": "UNIQUE (id, applicant_id)"
    },
    {
      "name": "hb2_applications_mode_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (mode = ANY (ARRAY['review_first'::text, 'full_automation'::text]))"
    },
    {
      "name": "hb2_applications_opportunity_id_fkey",
      "type": "f",
      "table": "hb2_applications",
      "validated": true,
      "definition": "FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE RESTRICT"
    },
    {
      "name": "hb2_applications_outcome_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (outcome IS NULL OR (outcome = ANY (ARRAY['interview'::text, 'rejected'::text, 'offer'::text, 'no_response'::text])))"
    },
    {
      "name": "hb2_applications_outcome_pair_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (outcome IS NULL AND outcome_recorded_at IS NULL OR outcome IS NOT NULL AND outcome_recorded_at IS NOT NULL)"
    },
    {
      "name": "hb2_applications_pkey",
      "type": "p",
      "table": "hb2_applications",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_applications_review_approval_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (mode <> 'review_first'::text OR (status <> ALL (ARRAY['queued'::text, 'sending'::text, 'sent'::text])) OR approval_status = 'approved'::text)"
    },
    {
      "name": "hb2_applications_status_check",
      "type": "c",
      "table": "hb2_applications",
      "validated": true,
      "definition": "CHECK (status = ANY (ARRAY['draft'::text, 'awaiting_approval'::text, 'approved'::text, 'queued'::text, 'sending'::text, 'sent'::text, 'failed'::text, 'expired'::text, 'withdrawn'::text, 'rejected'::text]))"
    },
    {
      "name": "hb2_audit_actor_hash_check",
      "type": "c",
      "table": "hb2_audit_logs",
      "validated": true,
      "definition": "CHECK (actor_id_hash IS NULL OR actor_id_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_audit_actor_type_check",
      "type": "c",
      "table": "hb2_audit_logs",
      "validated": true,
      "definition": "CHECK (actor_type = ANY (ARRAY['applicant'::text, 'admin'::text, 'system'::text]))"
    },
    {
      "name": "hb2_audit_ip_hash_check",
      "type": "c",
      "table": "hb2_audit_logs",
      "validated": true,
      "definition": "CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_audit_logs_pkey",
      "type": "p",
      "table": "hb2_audit_logs",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_audit_target_hash_check",
      "type": "c",
      "table": "hb2_audit_logs",
      "validated": true,
      "definition": "CHECK (target_id_hash IS NULL OR target_id_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_consents_applicant_id_fkey",
      "type": "f",
      "table": "hb2_consents",
      "validated": true,
      "definition": "FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_consents_ip_hash_check",
      "type": "c",
      "table": "hb2_consents",
      "validated": true,
      "definition": "CHECK (ip_hash IS NULL OR ip_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_consents_pkey",
      "type": "p",
      "table": "hb2_consents",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_consents_type_check",
      "type": "c",
      "table": "hb2_consents",
      "validated": true,
      "definition": "CHECK (consent_type = ANY (ARRAY['ai_processing'::text, 'opportunity_matching'::text, 'profile_analysis'::text, 'full_automation'::text]))"
    },
    {
      "name": "hb2_evidence_confidence_check",
      "type": "c",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "CHECK (confidence IS NULL OR confidence >= 0::numeric AND confidence <= 1::numeric)"
    },
    {
      "name": "hb2_evidence_confirmed_proof_check",
      "type": "c",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "CHECK (verdict <> 'confirmed'::text OR quote IS NOT NULL AND length(TRIM(BOTH FROM quote)) > 0 AND quote_hash IS NOT NULL AND source_url IS NOT NULL)"
    },
    {
      "name": "hb2_evidence_fact_key_check",
      "type": "c",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "CHECK (fact_key = ANY (ARRAY['deadline'::text, 'apply_url'::text, 'apply_email'::text, 'eligibility'::text, 'funding'::text, 'org_name'::text, 'logo'::text, 'requirements'::text]))"
    },
    {
      "name": "hb2_evidence_opportunity_id_fkey",
      "type": "f",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE SET NULL"
    },
    {
      "name": "hb2_evidence_pkey",
      "type": "p",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_evidence_quote_check",
      "type": "c",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "CHECK (quote IS NULL OR length(quote) <= 500)"
    },
    {
      "name": "hb2_evidence_quote_hash_check",
      "type": "c",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "CHECK (quote_hash IS NULL OR quote_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_evidence_run_id_fkey",
      "type": "f",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "FOREIGN KEY (run_id) REFERENCES hb2_research_runs(id) ON DELETE SET NULL"
    },
    {
      "name": "hb2_evidence_source_url_check",
      "type": "c",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "CHECK (source_url IS NULL OR source_url ~ '^https://'::text)"
    },
    {
      "name": "hb2_evidence_verdict_check",
      "type": "c",
      "table": "hb2_evidence",
      "validated": true,
      "definition": "CHECK (verdict = ANY (ARRAY['pending'::text, 'confirmed'::text, 'contradicted'::text, 'unverifiable'::text]))"
    },
    {
      "name": "hb2_follow_ups_application_id_fkey",
      "type": "f",
      "table": "hb2_follow_ups",
      "validated": true,
      "definition": "FOREIGN KEY (application_id) REFERENCES hb2_applications(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_follow_ups_kind_check",
      "type": "c",
      "table": "hb2_follow_ups",
      "validated": true,
      "definition": "CHECK (kind = ANY (ARRAY['check_in'::text, 'thank_you'::text, 'outcome_ask'::text]))"
    },
    {
      "name": "hb2_follow_ups_pkey",
      "type": "p",
      "table": "hb2_follow_ups",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_follow_ups_sent_check",
      "type": "c",
      "table": "hb2_follow_ups",
      "validated": true,
      "definition": "CHECK (sent_at IS NULL OR status = 'done'::text)"
    },
    {
      "name": "hb2_follow_ups_status_check",
      "type": "c",
      "table": "hb2_follow_ups",
      "validated": true,
      "definition": "CHECK (status = ANY (ARRAY['scheduled'::text, 'due'::text, 'done'::text, 'skipped'::text]))"
    },
    {
      "name": "hb2_jobs_attempts_check",
      "type": "c",
      "table": "hb2_jobs",
      "validated": true,
      "definition": "CHECK (attempts >= 0)"
    },
    {
      "name": "hb2_jobs_dedupe_key_check",
      "type": "c",
      "table": "hb2_jobs",
      "validated": true,
      "definition": "CHECK (dedupe_key IS NULL OR length(TRIM(BOTH FROM dedupe_key)) > 0)"
    },
    {
      "name": "hb2_jobs_job_type_check",
      "type": "c",
      "table": "hb2_jobs",
      "validated": true,
      "definition": "CHECK (job_type = ANY (ARRAY['discovery_run'::text, 'match_applicant'::text, 'match_opportunity'::text, 'draft_application'::text, 'follow_up_check'::text, 'deadline_reminder'::text, 'outcome_check'::text, 'memory_update'::text, 'email_reply_process'::text]))"
    },
    {
      "name": "hb2_jobs_lock_pair_check",
      "type": "c",
      "table": "hb2_jobs",
      "validated": true,
      "definition": "CHECK (locked_at IS NULL AND locked_by IS NULL OR locked_at IS NOT NULL AND locked_by IS NOT NULL)"
    },
    {
      "name": "hb2_jobs_max_attempts_check",
      "type": "c",
      "table": "hb2_jobs",
      "validated": true,
      "definition": "CHECK (max_attempts > 0)"
    },
    {
      "name": "hb2_jobs_payload_check",
      "type": "c",
      "table": "hb2_jobs",
      "validated": true,
      "definition": "CHECK (jsonb_typeof(payload) = 'object'::text)"
    },
    {
      "name": "hb2_jobs_pkey",
      "type": "p",
      "table": "hb2_jobs",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_jobs_status_check",
      "type": "c",
      "table": "hb2_jobs",
      "validated": true,
      "definition": "CHECK (status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text, 'dead'::text]))"
    },
    {
      "name": "hb2_login_token_expiry_check",
      "type": "c",
      "table": "hb2_login_tokens",
      "validated": true,
      "definition": "CHECK (expires_at > created_at)"
    },
    {
      "name": "hb2_login_token_hash_check",
      "type": "c",
      "table": "hb2_login_tokens",
      "validated": true,
      "definition": "CHECK (token_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_login_token_ip_hash_check",
      "type": "c",
      "table": "hb2_login_tokens",
      "validated": true,
      "definition": "CHECK (requested_ip_hash IS NULL OR requested_ip_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_login_token_lifecycle_check",
      "type": "c",
      "table": "hb2_login_tokens",
      "validated": true,
      "definition": "CHECK (NOT (consumed_at IS NOT NULL AND invalidated_at IS NOT NULL))"
    },
    {
      "name": "hb2_login_token_purpose_check",
      "type": "c",
      "table": "hb2_login_tokens",
      "validated": true,
      "definition": "CHECK (purpose = 'set_password'::text)"
    },
    {
      "name": "hb2_login_tokens_applicant_id_fkey",
      "type": "f",
      "table": "hb2_login_tokens",
      "validated": true,
      "definition": "FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_login_tokens_pkey",
      "type": "p",
      "table": "hb2_login_tokens",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_login_tokens_token_hash_key",
      "type": "u",
      "table": "hb2_login_tokens",
      "validated": true,
      "definition": "UNIQUE (token_hash)"
    },
    {
      "name": "hb2_matches_applicant_id_fkey",
      "type": "f",
      "table": "hb2_matches",
      "validated": true,
      "definition": "FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_matches_applicant_opportunity_unique",
      "type": "u",
      "table": "hb2_matches",
      "validated": true,
      "definition": "UNIQUE (applicant_id, opportunity_id)"
    },
    {
      "name": "hb2_matches_opportunity_id_fkey",
      "type": "f",
      "table": "hb2_matches",
      "validated": true,
      "definition": "FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_matches_pkey",
      "type": "p",
      "table": "hb2_matches",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_matches_reasons_check",
      "type": "c",
      "table": "hb2_matches",
      "validated": true,
      "definition": "CHECK (jsonb_typeof(reasons) = 'array'::text)"
    },
    {
      "name": "hb2_matches_score_check",
      "type": "c",
      "table": "hb2_matches",
      "validated": true,
      "definition": "CHECK (score >= 0 AND score <= 100)"
    },
    {
      "name": "hb2_matches_status_check",
      "type": "c",
      "table": "hb2_matches",
      "validated": true,
      "definition": "CHECK (status = ANY (ARRAY['new'::text, 'seen'::text, 'dismissed'::text, 'applied'::text]))"
    },
    {
      "name": "hb2_memories_confidence_check",
      "type": "c",
      "table": "hb2_memories",
      "validated": true,
      "definition": "CHECK (confidence >= 0::numeric AND confidence <= 1::numeric)"
    },
    {
      "name": "hb2_memories_key_check",
      "type": "c",
      "table": "hb2_memories",
      "validated": true,
      "definition": "CHECK (length(TRIM(BOTH FROM key)) > 0)"
    },
    {
      "name": "hb2_memories_memory_type_check",
      "type": "c",
      "table": "hb2_memories",
      "validated": true,
      "definition": "CHECK (memory_type = ANY (ARRAY['preference'::text, 'outcome'::text, 'pattern'::text, 'fact'::text]))"
    },
    {
      "name": "hb2_memories_owner_key_unique",
      "type": "u",
      "table": "hb2_memories",
      "validated": true,
      "definition": "UNIQUE NULLS NOT DISTINCT (owner_type, owner_id, memory_type, key)"
    },
    {
      "name": "hb2_memories_owner_pair_check",
      "type": "c",
      "table": "hb2_memories",
      "validated": true,
      "definition": "CHECK (owner_type = 'system'::text AND owner_id IS NULL OR owner_type <> 'system'::text AND owner_id IS NOT NULL)"
    },
    {
      "name": "hb2_memories_owner_type_check",
      "type": "c",
      "table": "hb2_memories",
      "validated": true,
      "definition": "CHECK (owner_type = ANY (ARRAY['applicant'::text, 'organization'::text, 'source'::text, 'system'::text]))"
    },
    {
      "name": "hb2_memories_pkey",
      "type": "p",
      "table": "hb2_memories",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_memories_source_check",
      "type": "c",
      "table": "hb2_memories",
      "validated": true,
      "definition": "CHECK (source = ANY (ARRAY['explicit'::text, 'inferred'::text, 'system'::text]))"
    },
    {
      "name": "hb2_notifications_applicant_id_fkey",
      "type": "f",
      "table": "hb2_notifications",
      "validated": true,
      "definition": "FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_notifications_application_id_fkey",
      "type": "f",
      "table": "hb2_notifications",
      "validated": true,
      "definition": "FOREIGN KEY (application_id) REFERENCES hb2_applications(id) ON DELETE SET NULL"
    },
    {
      "name": "hb2_notifications_kind_check",
      "type": "c",
      "table": "hb2_notifications",
      "validated": true,
      "definition": "CHECK (kind = ANY (ARRAY['match_found'::text, 'deadline_reminder'::text, 'follow_up_due'::text, 'outcome_check'::text, 'application_update'::text]))"
    },
    {
      "name": "hb2_notifications_opportunity_id_fkey",
      "type": "f",
      "table": "hb2_notifications",
      "validated": true,
      "definition": "FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE SET NULL"
    },
    {
      "name": "hb2_notifications_pkey",
      "type": "p",
      "table": "hb2_notifications",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_notifications_title_check",
      "type": "c",
      "table": "hb2_notifications",
      "validated": true,
      "definition": "CHECK (length(TRIM(BOTH FROM title)) > 0)"
    },
    {
      "name": "hb2_opportunities_application_url_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (application_url IS NULL OR application_url ~ '^https?://'::text)"
    },
    {
      "name": "hb2_opportunities_category_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (category = ANY (ARRAY['scholarship'::text, 'internship'::text, 'fellowship'::text, 'grant'::text, 'training'::text, 'admission'::text, 'job'::text]))"
    },
    {
      "name": "hb2_opportunities_country_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'::text)"
    },
    {
      "name": "hb2_opportunities_funding_type_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (funding_type IS NULL OR (funding_type = ANY (ARRAY['fully_funded'::text, 'partially_funded'::text, 'self_funded'::text, 'paid'::text, 'unpaid'::text, 'not_stated'::text])))"
    },
    {
      "name": "hb2_opportunities_logo_url_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (logo_url IS NULL OR logo_url ~ '^https://'::text AND length(logo_url) <= 2048)"
    },
    {
      "name": "hb2_opportunities_pkey",
      "type": "p",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_opportunities_source_hash_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (source_content_hash IS NULL OR source_content_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_opportunities_source_id_fkey",
      "type": "f",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "FOREIGN KEY (source_id) REFERENCES hb2_sources(id) ON DELETE RESTRICT"
    },
    {
      "name": "hb2_opportunities_source_url_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (source_url ~ '^https?://'::text)"
    },
    {
      "name": "hb2_opportunities_source_url_key",
      "type": "u",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "UNIQUE (source_url)"
    },
    {
      "name": "hb2_opportunities_status_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'expired'::text, 'withdrawn'::text]))"
    },
    {
      "name": "hb2_opportunities_template_version_check",
      "type": "c",
      "table": "hb2_opportunities",
      "validated": true,
      "definition": "CHECK (template_version >= 1)"
    },
    {
      "name": "hb2_outbox_application_id_fkey",
      "type": "f",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "FOREIGN KEY (application_id) REFERENCES hb2_applications(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_outbox_application_id_key",
      "type": "u",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "UNIQUE (application_id)"
    },
    {
      "name": "hb2_outbox_attempts_check",
      "type": "c",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "CHECK (attempts >= 0)"
    },
    {
      "name": "hb2_outbox_idempotency_key_key",
      "type": "u",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "UNIQUE (idempotency_key)"
    },
    {
      "name": "hb2_outbox_max_attempts_check",
      "type": "c",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "CHECK (max_attempts > 0)"
    },
    {
      "name": "hb2_outbox_pkey",
      "type": "p",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_outbox_provider_check",
      "type": "c",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "CHECK (provider = 'brevo'::text)"
    },
    {
      "name": "hb2_outbox_sent_check",
      "type": "c",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "CHECK (status <> 'sent'::text OR sent_at IS NOT NULL)"
    },
    {
      "name": "hb2_outbox_status_check",
      "type": "c",
      "table": "hb2_outbox",
      "validated": true,
      "definition": "CHECK (status = ANY (ARRAY['pending'::text, 'sending'::text, 'sent'::text, 'failed'::text, 'cancelled'::text]))"
    },
    {
      "name": "hb2_rate_limit_count_check",
      "type": "c",
      "table": "hb2_rate_limits",
      "validated": true,
      "definition": "CHECK (count >= 0)"
    },
    {
      "name": "hb2_rate_limit_hash_check",
      "type": "c",
      "table": "hb2_rate_limits",
      "validated": true,
      "definition": "CHECK (key_hash ~ '^[0-9a-f]{64}$'::text)"
    },
    {
      "name": "hb2_rate_limit_scope_check",
      "type": "c",
      "table": "hb2_rate_limits",
      "validated": true,
      "definition": "CHECK (scope ~ '^[a-z0-9_]{1,64}$'::text)"
    },
    {
      "name": "hb2_rate_limits_pkey",
      "type": "p",
      "table": "hb2_rate_limits",
      "validated": true,
      "definition": "PRIMARY KEY (scope, key_hash, window_start)"
    },
    {
      "name": "hb2_research_runs_budget_check",
      "type": "c",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "CHECK (jsonb_typeof(budget) = 'object'::text)"
    },
    {
      "name": "hb2_research_runs_cost_check",
      "type": "c",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "CHECK (cost_estimate_usd >= 0::numeric)"
    },
    {
      "name": "hb2_research_runs_counters_check",
      "type": "c",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "CHECK (model_calls >= 0 AND fetch_count >= 0 AND evidence_count >= 0 AND draft_count >= 0)"
    },
    {
      "name": "hb2_research_runs_goal_check",
      "type": "c",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "CHECK (length(TRIM(BOTH FROM goal)) > 0 AND length(goal) <= 500)"
    },
    {
      "name": "hb2_research_runs_pkey",
      "type": "p",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_research_runs_plan_check",
      "type": "c",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "CHECK (jsonb_typeof(plan) = 'object'::text)"
    },
    {
      "name": "hb2_research_runs_request_source_check",
      "type": "c",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "CHECK (request_source = ANY (ARRAY['admin'::text, 'applicant'::text, 'system'::text]))"
    },
    {
      "name": "hb2_research_runs_status_check",
      "type": "c",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "CHECK (status = ANY (ARRAY['planning'::text, 'running'::text, 'verifying'::text, 'drafted'::text, 'failed'::text, 'blocked'::text, 'cancelled'::text]))"
    },
    {
      "name": "hb2_research_runs_time_order_check",
      "type": "c",
      "table": "hb2_research_runs",
      "validated": true,
      "definition": "CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at)"
    },
    {
      "name": "hb2_research_steps_attempts_check",
      "type": "c",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "CHECK (attempts >= 0)"
    },
    {
      "name": "hb2_research_steps_dedupe_key_check",
      "type": "c",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "CHECK (dedupe_key IS NULL OR length(TRIM(BOTH FROM dedupe_key)) > 0)"
    },
    {
      "name": "hb2_research_steps_payload_check",
      "type": "c",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "CHECK (jsonb_typeof(payload) = 'object'::text)"
    },
    {
      "name": "hb2_research_steps_pkey",
      "type": "p",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_research_steps_result_check",
      "type": "c",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "CHECK (jsonb_typeof(result) = 'object'::text)"
    },
    {
      "name": "hb2_research_steps_run_id_fkey",
      "type": "f",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "FOREIGN KEY (run_id) REFERENCES hb2_research_runs(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_research_steps_status_check",
      "type": "c",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "CHECK (status = ANY (ARRAY['pending'::text, 'running'::text, 'done'::text, 'failed'::text, 'skipped'::text]))"
    },
    {
      "name": "hb2_research_steps_step_type_check",
      "type": "c",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "CHECK (step_type = ANY (ARRAY['planner'::text, 'searcher'::text, 'fetcher'::text, 'extractor'::text, 'verifier'::text, 'scorer'::text]))"
    },
    {
      "name": "hb2_research_steps_time_order_check",
      "type": "c",
      "table": "hb2_research_steps",
      "validated": true,
      "definition": "CHECK (finished_at IS NULL OR started_at IS NULL OR finished_at >= started_at)"
    },
    {
      "name": "hb2_saved_opportunities_applicant_id_fkey",
      "type": "f",
      "table": "hb2_saved_opportunities",
      "validated": true,
      "definition": "FOREIGN KEY (applicant_id) REFERENCES hb2_applicants(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_saved_opportunities_opportunity_id_fkey",
      "type": "f",
      "table": "hb2_saved_opportunities",
      "validated": true,
      "definition": "FOREIGN KEY (opportunity_id) REFERENCES hb2_opportunities(id) ON DELETE CASCADE"
    },
    {
      "name": "hb2_saved_opportunities_pkey",
      "type": "p",
      "table": "hb2_saved_opportunities",
      "validated": true,
      "definition": "PRIMARY KEY (applicant_id, opportunity_id)"
    },
    {
      "name": "hb2_settings_key_check",
      "type": "c",
      "table": "hb2_settings",
      "validated": true,
      "definition": "CHECK (key ~ '^[a-z0-9_]{1,64}$'::text)"
    },
    {
      "name": "hb2_settings_pkey",
      "type": "p",
      "table": "hb2_settings",
      "validated": true,
      "definition": "PRIMARY KEY (key)"
    },
    {
      "name": "hb2_sources_base_url_check",
      "type": "c",
      "table": "hb2_sources",
      "validated": true,
      "definition": "CHECK (base_url IS NULL OR base_url ~ '^https?://'::text)"
    },
    {
      "name": "hb2_sources_name_key",
      "type": "u",
      "table": "hb2_sources",
      "validated": true,
      "definition": "UNIQUE (name)"
    },
    {
      "name": "hb2_sources_pkey",
      "type": "p",
      "table": "hb2_sources",
      "validated": true,
      "definition": "PRIMARY KEY (id)"
    },
    {
      "name": "hb2_sources_type_check",
      "type": "c",
      "table": "hb2_sources",
      "validated": true,
      "definition": "CHECK (source_type = ANY (ARRAY['website'::text, 'rss'::text, 'api'::text, 'manual'::text]))"
    }
  ],
  "postgres_version": "17.11",
  "privilege_summary": [
    {
      "table": "hb2_admin_allowlist",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_admin_allowlist",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_admin_login_tokens",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_admin_login_tokens",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "TRIGGER,REFERENCES,TRUNCATE,INSERT,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_admin_sessions",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "DELETE,TRIGGER,REFERENCES,TRUNCATE,UPDATE,SELECT,INSERT"
    },
    {
      "table": "hb2_admin_sessions",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_applicant_documents",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "SELECT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,INSERT"
    },
    {
      "table": "hb2_applicant_documents",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_applicant_sessions",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_applicant_sessions",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_applicants",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,INSERT"
    },
    {
      "table": "hb2_applicants",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_application_events",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_application_events",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_applications",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_applications",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_audit_logs",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT,INSERT"
    },
    {
      "table": "hb2_audit_logs",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_consents",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_consents",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "SELECT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,INSERT"
    },
    {
      "table": "hb2_evidence",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_evidence",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "TRIGGER,SELECT,UPDATE,DELETE,INSERT,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_follow_ups",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "DELETE,TRIGGER,REFERENCES,TRUNCATE,UPDATE,SELECT,INSERT"
    },
    {
      "table": "hb2_follow_ups",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,INSERT"
    },
    {
      "table": "hb2_jobs",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_jobs",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_login_tokens",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_login_tokens",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "REFERENCES,TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE"
    },
    {
      "table": "hb2_matches",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_matches",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_memories",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_memories",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_notifications",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_notifications",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_opportunities",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_opportunities",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT,TRIGGER"
    },
    {
      "table": "hb2_outbox",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_outbox",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_rate_limits",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT,INSERT"
    },
    {
      "table": "hb2_rate_limits",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT,INSERT,TRIGGER"
    },
    {
      "table": "hb2_research_runs",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_research_runs",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_research_steps",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRUNCATE,TRIGGER,REFERENCES,INSERT,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_research_steps",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "INSERT,TRIGGER,REFERENCES,TRUNCATE,DELETE,UPDATE,SELECT"
    },
    {
      "table": "hb2_saved_opportunities",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER"
    },
    {
      "table": "hb2_saved_opportunities",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_settings",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_settings",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "TRIGGER,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES"
    },
    {
      "table": "hb2_sources",
      "grantee": "postgres",
      "grantable": true,
      "privileges": "TRIGGER,SELECT,UPDATE,DELETE,TRUNCATE,REFERENCES,INSERT"
    },
    {
      "table": "hb2_sources",
      "grantee": "service_role",
      "grantable": false,
      "privileges": "REFERENCES,INSERT,SELECT,UPDATE,DELETE,TRUNCATE,TRIGGER"
    }
  ],
  "function_privileges": [
    {
      "grantee": "postgres",
      "routine": "hb2_claim_send_slot",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "service_role",
      "routine": "hb2_claim_send_slot",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "postgres",
      "routine": "hb2_cleanup_expired_artifacts",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "service_role",
      "routine": "hb2_cleanup_expired_artifacts",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "postgres",
      "routine": "hb2_consume_admin_login_token",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "service_role",
      "routine": "hb2_consume_admin_login_token",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "postgres",
      "routine": "hb2_consume_login_token",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "service_role",
      "routine": "hb2_consume_login_token",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "postgres",
      "routine": "hb2_increment_rate_limit",
      "privileges": "EXECUTE"
    },
    {
      "grantee": "service_role",
      "routine": "hb2_increment_rate_limit",
      "privileges": "EXECUTE"
    }
  ]
}
```
