-- =====================================================================
-- PDA9 CONNECT - RESET: menghapus SEMUA tabel dan data aplikasi (warga, pembayaran, kas, role, audit)
-- Pakai hanya jika ingin mulai dari nol. Setelah ini jalankan lagi skema lengkap (pda9-schema.sql).
-- Akun login di Authentication > Users TIDAK terhapus, tetapi tautan profilnya hilang
-- (jalankan lagi SQL "insert into public.profiles ..." dari README).
-- =====================================================================
drop policy if exists receipts_read   on storage.objects;
drop policy if exists receipts_insert on storage.objects;
drop policy if exists receipts_delete on storage.objects;

drop view if exists public.v_house_balance, public.v_cash_ledger, public.v_invoice_status, public.v_monthly_dues cascade;

drop table if exists public.audit_log, public.billing_reminders, public.message_templates,
  public.incomes, public.expenses, public.expense_categories, public.payments, public.invoices, public.fee_rules,
  public.houses, public.profiles, public.role_permissions, public.roles, public.permissions cascade;

do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('is_staff','has_permission','fee_for','generate_invoices','apply_fee_rules',
                               'render_billing_message','public_dashboard','public_block_grid',
                               'public_house_status','public_monthly')
  loop execute 'drop function ' || r.sig || ' cascade'; end loop;
end $$;

drop schema if exists private cascade;
drop type if exists public.resident_status, public.payment_method cascade;
