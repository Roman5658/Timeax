export async function provisionSyntheticBilling(db){
 await db.exec(`create table timeax_core.billing_profiles (organization_id uuid primary key,
  revision integer not null, profile jsonb not null);
  insert into timeax_core.billing_profiles
  select id,1,'{"name":"Fictional Example","nip":"5260250274","street":"Testowa 1","postalCode":"00-001","city":"Warszawa","email":"accounts@example.invalid"}'::jsonb
  from timeax_core.organizations;`);
}
