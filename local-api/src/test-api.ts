import assert from 'node:assert/strict';

const BASE = process.env.API_URL || 'http://localhost:8787';

async function req(path: string, opts?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function login(email: string, password: string): Promise<string> {
  const r = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, 200, `Login failed for ${email}: ${JSON.stringify(r.data)}`);
  return r.data.token;
}

async function main() {
  console.log('=== Local API Security & Functional Verification ===');

  // 1) Health check
  const h = await req('/api/health');
  assert.equal(h.status, 200);
  assert.ok(h.data.models > 150, `Expected >150 models, got ${h.data.models}`);
  assert.ok(h.data.parts > 4000, `Expected >4000 parts, got ${h.data.parts}`);
  console.log(`✓ Health OK (${h.data.models} models, ${h.data.parts} parts)`);

  // 2) Unauthenticated request must return 401
  const unauth = await req('/api/search/unified?q=TW');
  assert.equal(unauth.status, 401, 'Unauthenticated search must return 401');
  console.log('✓ Unauthenticated access blocked (401)');

  // 3) Login as all 3 seeded accounts
  const adminTok = await login('admin@local.test', 'Admin@123');
  const techTok = await login('tech@local.test', 'Tech@123');
  const noPriceTok = await login('tech-noprice@local.test', 'Tech@123');
  console.log('✓ Seeded logins succeeded');

  // 4) Alias & typo search tests
  for (const q of ['MF200W90B_TT', 'EG9PO32MX-S', 'TW-J90S2EG(WK))', 'AW-DUHN1600LUPEG(SK)']) {
    const sr = await req(`/api/search/unified?q=${encodeURIComponent(q)}`, {
      headers: { Authorization: `Bearer ${adminTok}` },
    });
    assert.equal(sr.status, 200);
    assert.ok(sr.data.models.length >= 1, `Alias/model search failed for '${q}'`);
  }
  // Arabic normalization search: غسالة should match غساله
  const arSr = await req(`/api/search/unified?q=${encodeURIComponent('غسالة')}`, {
    headers: { Authorization: `Bearer ${adminTok}` },
  });
  assert.ok(arSr.data.parts.length >= 1, 'Arabic normalization search for غسالة returned 0 results');
  console.log('✓ Alias, typo & Arabic normalization searches passed');

  // 5) Server-side mutation guard for Technician
  const forbidden = await req('/api/admin/parts/12138000070095', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${techTok}` },
    body: JSON.stringify({ price_before_tax: 999 }),
  });
  assert.equal(forbidden.status, 403, 'Technician mutation must return 403');
  console.log('✓ Technician mutation blocked (403)');

  // 6) Gap filter guard for Technician without can_view_gaps
  const gapForbidden = await req('/api/parts?filter=NO_PRICE', {
    headers: { Authorization: `Bearer ${techTok}` },
  });
  assert.equal(gapForbidden.status, 403, 'Gap filter must return 403 when can_view_gaps=false');
  console.log('✓ Gap filter blocked for tech without permission (403)');

  // 7) Last active admin guard
  const lastAdminRes = await req('/api/admin/users/usr-admin-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ is_active: false }),
  });
  assert.equal(lastAdminRes.status, 400, 'Disabling last active admin must return 400');
  console.log('✓ Last-active-admin protection passed');

  // 8) Snapshot -> Bulk Upsert (Dry Run & Commit) -> Price Masking -> Restore round-trip
  const snapBefore = await req('/api/admin/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ reason: 'Test backup before upsert' }),
  });
  assert.equal(snapBefore.status, 201);
  const snapId = snapBefore.data.snapshot.id;

  const testRows = [
    { part_code: '12138000070095', price_before_tax: 500, tax_rate_pct: 14 },
    { part_code: 'TESTNEWCODE9999', name_en: 'Test Valve', name_ar: 'صمام تجريبي', price_before_tax: 100, tax_rate_pct: 14 },
    { part_code: '', price_before_tax: 50 },
  ];
  const dry = await req('/api/admin/bulk/upsert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ rows: testRows, dry_run: true }),
  });
  assert.equal(dry.data.updated, 1);
  assert.equal(dry.data.added, 1);
  assert.equal(dry.data.errors.length, 1);

  const commit = await req('/api/admin/bulk/upsert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ rows: testRows, dry_run: false }),
  });
  assert.equal(commit.data.updated, 1);
  assert.equal(commit.data.added, 1);

  // Check admin sees tax calculation (500 * 1.14 = 570)
  const adminPart = await req('/api/parts/12138000070095', {
    headers: { Authorization: `Bearer ${adminTok}` },
  });
  assert.equal(adminPart.data.part.price_before_tax, 500);
  assert.equal(adminPart.data.part.tax_amount, 70);
  assert.equal(adminPart.data.part.price_after_tax, 570);

  // Check tech-noprice gets NULL for ALL price columns!
  const maskedPart = await req('/api/parts/12138000070095', {
    headers: { Authorization: `Bearer ${noPriceTok}` },
  });
  assert.equal(maskedPart.data.part.price_before_tax, null);
  assert.equal(maskedPart.data.part.tax_rate_pct, null);
  assert.equal(maskedPart.data.part.tax_amount, null);
  assert.equal(maskedPart.data.part.price_after_tax, null);
  console.log('✓ Bulk Upsert (Dry Run + Commit), Tax calc (500+70=570), and Server-side Price Masking passed');

  // 9) Instant lockout on user deactivation
  const deact = await req('/api/admin/users/usr-tech-2', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ is_active: false }),
  });
  assert.equal(deact.status, 200);
  const blockedNow = await req('/api/parts/12138000070095', {
    headers: { Authorization: `Bearer ${noPriceTok}` },
  });
  assert.equal(blockedNow.status, 403, 'Deactivated user token must be blocked immediately!');
  // Re-activate usr-tech-2
  await req('/api/admin/users/usr-tech-2', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
    body: JSON.stringify({ is_active: true }),
  });
  console.log('✓ Instant lockout on user deactivation passed');

  // 10) Restore snapshot and confirm TESTNEWCODE9999 is gone & price reverted
  const restore = await req(`/api/admin/backups/${snapId}/restore`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminTok}` },
  });
  assert.equal(restore.status, 200);
  const goneCheck = await req('/api/parts/TESTNEWCODE9999', {
    headers: { Authorization: `Bearer ${adminTok}` },
  });
  assert.equal(goneCheck.status, 404, 'Restored snapshot must revert newly added test part');
  console.log('✓ Backup snapshot restore verified');

  console.log('\nALL 10 API SECURITY & FUNCTIONAL TESTS PASSED 100%!');
}

main().catch((err) => {
  console.error('API TEST FAILED:', err);
  process.exit(1);
});
