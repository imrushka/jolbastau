-- A payment that came by bank transfer from a company (a legal entity) on the client's behalf.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'LEGAL_ENTITY' BEFORE 'OTHER';
