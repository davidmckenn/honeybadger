-- HONEYBADGER HB2 additive schema proposal
-- REVIEW ONLY. NOT EXECUTED. NOT A FORMAL MIGRATION.
-- Target: isolated staging first, after migration-history reconciliation.
-- Never apply to production without separate explicit founder approval.

begin;

create table if not exists public.hb2_organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 200),
  organisation_type text not null check (organisation_type in ('community_group','ngo','registered_organisation','other')),
  registration_status text not null default 'not_required'
    check (registration_status in ('not_required','pending','registered','not_registered','unknown')),
  registration_authority text,
  registration_number text,
  registered_on date,
  country_code text,
  district text,
  community text,
  address_text text,
  website_url text,
  contact_email text,
  contact_phone text,
  mission text,
  sector text,
  operating_since date,
  governance_summary text,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','pending_review','verified','rejected')),
  verified_at timestamptz,
  verified_by text,
  created_by_applicant_id uuid not null references public.hb2_applicants(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint hb2_organisations_registration_pair_check
    check ((registration_status = 'registered' and nullif(btrim(registration_number),'') is not null)
        or registration_status <> 'registered')
);

create table if not exists public.hb2_organisation_memberships (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.hb2_organisations(id) on delete cascade,
  applicant_id uuid not null references public.hb2_applicants(id) on delete cascade,
  role text not null check (role in ('owner','authorised_representative','administrator','contributor')),
  membership_status text not null default 'active'
    check (membership_status in ('invited','active','suspended','revoked')),
  invited_by_applicant_id uuid references public.hb2_applicants(id),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, applicant_id)
);
create index if not exists hb2_org_memberships_applicant_idx
  on public.hb2_organisation_memberships(applicant_id, membership_status);
create index if not exists hb2_org_memberships_org_role_idx
  on public.hb2_organisation_memberships(organisation_id, role, membership_status);

create table if not exists public.hb2_organisation_invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.hb2_organisations(id) on delete cascade,
  email_normalized text not null,
  role text not null check (role in ('administrator','contributor','authorised_representative')),
  token_hash text not null unique,
  invited_by_applicant_id uuid not null references public.hb2_applicants(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (email_normalized = lower(btrim(email_normalized)))
);
create index if not exists hb2_org_invitations_org_idx
  on public.hb2_organisation_invitations(organisation_id, expires_at);

create table if not exists public.hb2_projects (
  id uuid primary key default gen_random_uuid(),
  individual_owner_id uuid references public.hb2_applicants(id),
  organisation_owner_id uuid references public.hb2_organisations(id) on delete cascade,
  title text not null check (length(btrim(title)) between 3 and 240),
  problem_statement text,
  project_summary text,
  community text,
  country_code text,
  district text,
  location_text text,
  sector text,
  target_beneficiaries text,
  objectives jsonb not null default '[]'::jsonb check (jsonb_typeof(objectives) = 'array'),
  activities jsonb not null default '[]'::jsonb check (jsonb_typeof(activities) = 'array'),
  expected_outcomes jsonb not null default '[]'::jsonb check (jsonb_typeof(expected_outcomes) = 'array'),
  implementation_start date,
  implementation_end date,
  requested_amount numeric(14,2),
  currency_code text,
  co_funding_amount numeric(14,2),
  budget jsonb not null default '{}'::jsonb check (jsonb_typeof(budget) = 'object'),
  status text not null default 'draft' check (status in ('draft','ready','archived')),
  created_by_applicant_id uuid not null references public.hb2_applicants(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hb2_projects_exactly_one_owner_check
    check ((individual_owner_id is not null)::int + (organisation_owner_id is not null)::int = 1),
  constraint hb2_projects_date_order_check
    check (implementation_end is null or implementation_start is null or implementation_end >= implementation_start),
  constraint hb2_projects_amounts_check
    check ((requested_amount is null or requested_amount >= 0)
       and (co_funding_amount is null or co_funding_amount >= 0))
);
create index if not exists hb2_projects_individual_idx on public.hb2_projects(individual_owner_id, status);
create index if not exists hb2_projects_organisation_idx on public.hb2_projects(organisation_owner_id, status);

create table if not exists public.hb2_organisation_documents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.hb2_organisations(id) on delete cascade,
  document_type text not null,
  original_filename text not null,
  storage_bucket text not null default 'hb2-private-documents',
  storage_path text not null unique,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  content_hash text,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','pending_review','verified','rejected')),
  uploaded_by_applicant_id uuid not null references public.hb2_applicants(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hb2_org_documents_org_idx
  on public.hb2_organisation_documents(organisation_id, document_type);

create table if not exists public.hb2_opportunity_eligibility_rules (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.hb2_opportunities(id) on delete cascade,
  rule_group text not null default 'applicant_type'
    check (rule_group in ('applicant_type','geography','registration','organisation_age','sector','project_stage','funding_amount','co_funding','other')),
  applicant_type text check (applicant_type is null or applicant_type in ('individual','community_group','ngo','registered_organisation')),
  criterion_key text not null,
  operator text not null default 'equals'
    check (operator in ('equals','not_equals','in','not_in','gte','lte','contains','requires','prohibits')),
  expected_value jsonb not null default 'null'::jsonb,
  decision text not null check (decision in ('allow','deny','unknown')),
  is_mandatory boolean not null default true,
  source_evidence_id uuid references public.hb2_evidence(id),
  source_url text not null,
  source_domain text,
  source_quote text not null,
  source_hash text not null,
  source_retrieved_at timestamptz not null,
  effective_from timestamptz,
  effective_until timestamptz,
  verification_status text not null default 'pending'
    check (verification_status in ('pending','confirmed','contradicted','unverifiable')),
  reviewed_by text,
  reviewed_at timestamptz,
  rule_version integer not null default 1 check (rule_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (rule_group <> 'applicant_type' or applicant_type is not null),
  check (effective_until is null or effective_from is null or effective_until > effective_from),
  check (decision <> 'allow' or (verification_status = 'confirmed' and source_evidence_id is not null))
);
create index if not exists hb2_eligibility_rules_opportunity_idx
  on public.hb2_opportunity_eligibility_rules(opportunity_id, rule_group, applicant_type);
create index if not exists hb2_eligibility_rules_current_idx
  on public.hb2_opportunity_eligibility_rules(opportunity_id, verification_status, effective_until);

create table if not exists public.hb2_eligibility_evaluations (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.hb2_opportunities(id),
  applicant_id uuid references public.hb2_applicants(id),
  organisation_id uuid references public.hb2_organisations(id),
  applicant_type text not null check (applicant_type in ('individual','community_group','ngo','registered_organisation')),
  result text not null check (result in ('eligible','needs_review','ineligible','blocked')),
  drafting_allowed boolean not null default false check (drafting_allowed = (result = 'eligible')),
  blocker_codes jsonb not null default '[]'::jsonb check (jsonb_typeof(blocker_codes) = 'array'),
  applicant_facts_snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(applicant_facts_snapshot) = 'object'),
  rule_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(rule_snapshot) = 'array'),
  evidence_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence_snapshot) = 'array'),
  opportunity_source_hash text,
  evaluator_version text not null,
  evaluated_at timestamptz not null default now(),
  expires_at timestamptz,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint hb2_eligibility_evaluation_exactly_one_subject
    check ((applicant_id is not null)::int + (organisation_id is not null)::int = 1),
  constraint hb2_eligibility_evaluation_subject_type_check
    check ((applicant_id is not null and applicant_type = 'individual')
        or (organisation_id is not null and applicant_type <> 'individual'))
);
create index if not exists hb2_eligibility_eval_opportunity_idx
  on public.hb2_eligibility_evaluations(opportunity_id, evaluated_at desc);
create index if not exists hb2_eligibility_eval_individual_idx
  on public.hb2_eligibility_evaluations(applicant_id, evaluated_at desc)
  where applicant_id is not null;
create index if not exists hb2_eligibility_eval_org_idx
  on public.hb2_eligibility_evaluations(organisation_id, evaluated_at desc)
  where organisation_id is not null;

-- Keep the three founder-approved public opportunity areas distinct from
-- legacy/internal category values. Existing category data is preserved.
alter table public.hb2_opportunities
  add column if not exists public_area text;
alter table public.hb2_opportunities
  add constraint hb2_opportunities_public_area_check
  check (public_area is null or public_area in (
    'scholarships','fellowships','development_projects_funding'
  )) not valid;
update public.hb2_opportunities
set public_area = case
  when category = 'scholarship' then 'scholarships'
  when category = 'fellowship' then 'fellowships'
  when category = 'grant' then 'development_projects_funding'
  else null
end
where public_area is null;
create index if not exists hb2_opportunities_public_area_status_idx
  on public.hb2_opportunities(public_area, status, deadline_at);

-- Preserve applicant_id as the acting person. Existing rows remain individual.
alter table public.hb2_applications
  add column if not exists applicant_subject_type text not null default 'individual',
  add column if not exists applicant_organisation_id uuid references public.hb2_organisations(id),
  add column if not exists project_id uuid references public.hb2_projects(id),
  add column if not exists eligibility_evaluation_id uuid references public.hb2_eligibility_evaluations(id);

alter table public.hb2_applications
  add constraint hb2_applications_subject_consistency_check
  check (
    (applicant_subject_type = 'individual' and applicant_organisation_id is null)
    or
    (applicant_subject_type = 'organisation' and applicant_organisation_id is not null)
  ) not valid;

alter table public.hb2_applications
  add constraint hb2_applications_subject_type_check
  check (applicant_subject_type in ('individual','organisation')) not valid;

create index if not exists hb2_applications_organisation_idx
  on public.hb2_applications(applicant_organisation_id, created_at desc)
  where applicant_organisation_id is not null;
create index if not exists hb2_applications_project_idx
  on public.hb2_applications(project_id) where project_id is not null;
create index if not exists hb2_applications_eligibility_idx
  on public.hb2_applications(eligibility_evaluation_id) where eligibility_evaluation_id is not null;

-- RLS is enabled with no browser-role policies in this proposal.
-- The Worker remains the sole privileged access path until explicit policies are designed.
alter table public.hb2_organisations enable row level security;
alter table public.hb2_organisation_memberships enable row level security;
alter table public.hb2_organisation_invitations enable row level security;
alter table public.hb2_projects enable row level security;
alter table public.hb2_organisation_documents enable row level security;
alter table public.hb2_opportunity_eligibility_rules enable row level security;
alter table public.hb2_eligibility_evaluations enable row level security;

revoke all on public.hb2_organisations from anon, authenticated;
revoke all on public.hb2_organisation_memberships from anon, authenticated;
revoke all on public.hb2_organisation_invitations from anon, authenticated;
revoke all on public.hb2_projects from anon, authenticated;
revoke all on public.hb2_organisation_documents from anon, authenticated;
revoke all on public.hb2_opportunity_eligibility_rules from anon, authenticated;
revoke all on public.hb2_eligibility_evaluations from anon, authenticated;

commit;
