# HONEYBADGER production storage security snapshot

- Captured: 2026-12-21
- Project: `htlvdvqjaikgwtdfznoj`
- Read-only catalog inspection; no object listing, file access, or storage writes.
- Non-executable audit evidence only.

```json
{
  "buckets": [
    {
      "id": "hb2-private-documents",
      "name": "hb2-private-documents",
      "public": false,
      "file_size_limit": 20971520,
      "allowed_mime_types": [
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "image/jpeg",
        "image/png"
      ]
    },
    {
      "id": "hb2-public-assets",
      "name": "hb2-public-assets",
      "public": true,
      "file_size_limit": 2097152,
      "allowed_mime_types": [
        "image/png",
        "image/jpeg",
        "image/webp"
      ]
    }
  ],
  "storage_policies": null,
  "storage_object_rls": true,
  "public_schema_hb2_policy_count": 0
}
```
