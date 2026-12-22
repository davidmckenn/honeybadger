-- HONEYBADGER HB2 organisation/eligibility rollback proposal
-- DESTRUCTIVE: removes all data in the new tables and columns. Back up first.
-- REVIEW ONLY. NOT EXECUTED. NOT A FORMAL MIGRATION.
-- Use only against an isolated test copy after confirming the target schema and dependencies.
-- This SQL removes database objects only. It cannot delete the forward proposal or
-- application-integrity-guards SQL files from GitHub; remove those separately in a reviewed
-- repository change if that is genuinely intended.
-- Before execution, inspect dependent views, functions, triggers and foreign keys.

begin;
drop trigger if exists hb2_application_links on public.hb2_applications;
drop function if exists public.hb2_check_application_links();
alter table public.hb2_applications drop constraint if exists hb2_applications_subject_consistency_check,
  drop constraint if exists hb2_applications_subject_type_check,
  drop column if exists applicant_subject_type, drop column if exists applicant_organisation_id,
  drop column if exists project_id, drop column if exists eligibility_evaluation_id;
alter table public.hb2_opportunities drop column if exists public_area;
drop table if exists public.hb2_eligibility_evaluations, public.hb2_opportunity_eligibility_rules,
  public.hb2_organisation_documents, public.hb2_projects, public.hb2_organisation_invitations,
  public.hb2_organisation_memberships, public.hb2_organisations;
drop function if exists public.hb2_block_evaluation_update();
commit;
