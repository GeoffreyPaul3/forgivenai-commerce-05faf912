-- Phase 1 migration: add 'wholesaler' enum value to public.user_role.
-- Kept in its own migration so PostgreSQL commits the new enum label before
-- subsequent migrations reference 'wholesaler' in functions, constraints, and policies.
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'wholesaler';
