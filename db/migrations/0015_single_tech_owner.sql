-- This console has one deployer-provisioned TECH_OWNER account.
CREATE UNIQUE INDEX idx_tech_owners_singleton ON tech_owners ((1));
