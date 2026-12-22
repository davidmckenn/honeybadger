-- HONEYBADGER HB2 application-integrity guards
-- REVIEW ONLY. NOT EXECUTED. NOT A FORMAL MIGRATION.
-- Prerequisite: supabase/proposals/HB2-organisation-eligibility-schema.sql
-- Apply only to an isolated test copy after reviewing the prerequisite schema.
-- Never apply to staging or production without separate explicit founder approval.
--
-- Review notes:
-- - Confirm the exact existing FK constraint names before running the ALTER TABLE statements.
-- - This script is not rerun-safe: CREATE TRIGGER statements need existence guards or
--   explicit cleanup if the script is ever converted into a formal migration.
-- - Review deletion behavior for projects created by a person but owned by an
--   organisation, and evaluation rows referenced by applications, before execution.

begin;
create or replace function public.hb2_check_application_links() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.project_id is not null and not exists (select 1 from hb2_projects p where p.id = new.project_id and (
       (new.applicant_subject_type = 'individual' and p.individual_owner_id = new.applicant_id) or
       (new.applicant_subject_type = 'organisation' and p.organisation_owner_id = new.applicant_organisation_id))) then
    raise exception 'project belongs to a different applicant';
  end if;
  if new.eligibility_evaluation_id is not null and not exists (select 1 from hb2_eligibility_evaluations e
       where e.id = new.eligibility_evaluation_id and e.opportunity_id = new.opportunity_id and e.result = 'eligible' and (
       (new.applicant_subject_type = 'individual' and e.applicant_id = new.applicant_id) or
       (new.applicant_subject_type = 'organisation' and e.organisation_id = new.applicant_organisation_id))) then
    raise exception 'eligibility result does not match this application';
  end if;
  if new.applicant_subject_type = 'organisation' and not exists (select 1 from hb2_organisation_memberships m
       where m.organisation_id = new.applicant_organisation_id and m.applicant_id = new.applicant_id
       and m.membership_status = 'active') then
    raise exception 'person is not an active member of this organisation';
  end if;
  return new;
end $$;
create trigger hb2_application_links before insert or update of applicant_id, opportunity_id, project_id,
  applicant_subject_type, applicant_organisation_id, eligibility_evaluation_id
  on public.hb2_applications for each row execute function public.hb2_check_application_links();

-- Eligibility history: no edits. Deletion stays possible so account deletion still works.
create or replace function public.hb2_block_evaluation_update() returns trigger
language plpgsql as $$ begin raise exception 'eligibility evaluations cannot be edited'; end $$;
create trigger hb2_evaluation_no_update before update on public.hb2_eligibility_evaluations
  for each row execute function public.hb2_block_evaluation_update();

alter table public.hb2_eligibility_evaluations drop constraint hb2_eligibility_evaluations_applicant_id_fkey,
  add foreign key (applicant_id) references public.hb2_applicants(id) on delete cascade;
alter table public.hb2_projects drop constraint hb2_projects_individual_owner_id_fkey,
  drop constraint hb2_projects_created_by_applicant_id_fkey,
  add foreign key (individual_owner_id) references public.hb2_applicants(id) on delete cascade,
  add foreign key (created_by_applicant_id) references public.hb2_applicants(id) on delete cascade;
commit;
