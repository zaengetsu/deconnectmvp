import { auth, createChild, familyWithChild, registerParent, setFamilyPlan } from '../support/fixtures';
import { createHarness, type Harness, resetDb } from '../support/harness';

describe('Familles : profil, enfants, co-parents', () => {
  let h: Harness;
  beforeAll(async () => (h = await createHarness()));
  afterAll(() => h.close());
  beforeEach(() => resetDb(h.prisma));

  it('profil parent : lecture et mise à jour', async () => {
    const parent = await registerParent(h);
    const p = await h.http.get('/v1/profile').set(auth(parent.token)).expect(200);
    expect(p.body).toMatchObject({ id: parent.userId, subscription: { plan: 'free' } });
    const u = await h.http.patch('/v1/profile').set(auth(parent.token)).send({ fullName: 'Camille M.', city: 'Lyon', parentRole: 'maman' }).expect(200);
    expect(u.body).toMatchObject({ fullName: 'Camille M.', city: 'Lyon' });
    expect((await h.prisma.user.findUniqueOrThrow({ where: { id: parent.userId } })).fullName).toBe('Camille M.');
    await h.http.patch('/v1/profile').set(auth(parent.token)).send({ city: 'Paris' }).expect(200);
  });

  it('enfants : création avec préférences silencieuses par défaut, lecture, modification, archivage', async () => {
    const parent = await registerParent(h);
    const id = await createChild(h, parent, 'Lucas', 9);
    const prefs = await h.prisma.notificationPreference.findFirstOrThrow({ where: { childId: id } });
    expect(prefs.quietHoursStart?.toISOString().slice(11, 16)).toBe('20:30');

    const list = await h.http.get('/v1/children').set(auth(parent.token)).expect(200);
    expect(list.body).toEqual([expect.objectContaining({ id, displayName: 'Lucas', age: 9 })]);
    await h.http.get(`/v1/children/${id}`).set(auth(parent.token)).expect(200);
    const upd = await h.http.patch(`/v1/children/${id}`).set(auth(parent.token)).send({ age: 10 }).expect(200);
    expect(upd.body.age).toBe(10);

    await h.http.post('/v1/children').set(auth(parent.token)).send({ displayName: 'Bébé', age: 1 }).expect(400);
    await h.http.get('/v1/children/pas-un-uuid').set(auth(parent.token)).expect(400);

    await h.http.delete(`/v1/children/${id}`).set(auth(parent.token)).expect(200);
    expect((await h.http.get('/v1/children').set(auth(parent.token)).expect(200)).body).toHaveLength(0);
    await h.drain();
    expect(await h.prisma.outboxEvent.count({ where: { type: 'child.created', status: 'published' } })).toBe(1);
  });

  it('un nouveau code de liaison invalide le précédent', async () => {
    const parent = await registerParent(h);
    const id = await createChild(h, parent);
    const first = await h.http.post(`/v1/children/${id}/link-code`).set(auth(parent.token)).expect(201);
    await h.http.post(`/v1/children/${id}/link-code`).set(auth(parent.token)).expect(201);
    await h.http.post('/v1/auth/child/link').send({ code: first.body.code, pin: '1234' }).expect(400);
  });

  it('PIN choisi par le parent : un enfant jamais relié peut ouvrir son espace, le hash ne sort pas', async () => {
    const parent = await registerParent(h);
    const id = await createChild(h, parent, 'Léo', 8);
    const before = await h.http.get(`/v1/children/${id}`).set(auth(parent.token)).expect(200);
    expect(before.body).toMatchObject({ hasPin: false });
    expect(before.body).not.toHaveProperty('pinHash');
    await h.http.post('/v1/auth/child/login').send({ childId: id, pin: '1234' }).expect(400);

    await h.http.put(`/v1/children/${id}/pin`).set(auth(parent.token)).send({ pin: '12a4' }).expect(400);
    await h.http.put(`/v1/children/${id}/pin`).set(auth(parent.token)).send({ pin: '4321' }).expect(200);
    const list = await h.http.get('/v1/children').set(auth(parent.token)).expect(200);
    expect(list.body[0]).toMatchObject({ id, hasPin: true });
    expect(list.body[0]).not.toHaveProperty('pinHash');
    await h.http.post('/v1/auth/child/login').send({ childId: id, pin: '1234' }).expect(401);
    const ok = await h.http.post('/v1/auth/child/login').send({ childId: id, pin: '4321' }).expect(200);
    expect(ok.body.child.id).toBe(id);

    // Changer le PIN lève aussi le blocage après trop d'essais (recours en cas d'oubli).
    await h.prisma.child.update({ where: { id }, data: { pinLockedUntil: new Date('2099-01-01'), failedPinAttempts: 0 } });
    await h.http.put(`/v1/children/${id}/pin`).set(auth(parent.token)).send({ pin: '5555' }).expect(200);
    await h.http.post('/v1/auth/child/login').send({ childId: id, pin: '5555' }).expect(200);
  });

  it('PIN : réservé au parent de l’enfant', async () => {
    const a = await familyWithChild(h);
    const b = await registerParent(h);
    await h.http.put(`/v1/children/${a.childId}/pin`).set(auth(b.token)).send({ pin: '1111' }).expect(404);
    await h.http.put(`/v1/children/${a.childId}/pin`).set(auth(a.child.token)).send({ pin: '1111' }).expect(403);
    await h.http.put(`/v1/children/${a.childId}/pin`).send({ pin: '1111' }).expect(401);
  });

  it('les routes parent sont interdites aux enfants et aux autres familles', async () => {
    const a = await familyWithChild(h);
    const b = await registerParent(h);
    await h.http.get('/v1/children').set(auth(a.child.token)).expect(403);
    await h.http.get(`/v1/children/${a.childId}`).set(auth(b.token)).expect(404);
    await h.http.patch(`/v1/children/${a.childId}`).set(auth(b.token)).send({ age: 12 }).expect(404);
    await h.http.post(`/v1/children/${a.childId}/link-code`).set(auth(b.token)).expect(404);
  });

  it('la session enfant lit sa propre fiche, jamais celle d’un autre enfant', async () => {
    const a = await familyWithChild(h);
    const other = await familyWithChild(h, { name: 'Lucas' });
    const own = await h.http.get(`/v1/children/${a.childId}`).set(auth(a.child.token)).expect(200);
    expect(own.body.id).toBe(a.childId);
    await h.http.get(`/v1/children/${other.childId}`).set(auth(a.child.token)).expect(404);
    await h.http.patch(`/v1/children/${a.childId}`).set(auth(a.child.token)).send({ age: 12 }).expect(403);
  });

  it('co-parent : invitation, acceptation, liste et révocation', async () => {
    const owner = await registerParent(h, 'Camille');
    const other = await registerParent(h, 'Alex');
    // Plan gratuit : un second parent, sans abonnement.
    const inv = await h.http.post('/v1/family/invitations').set(auth(owner.token)).send({ memberRole: 'co_parent', email: other.email }).expect(201);

    await h.http.post('/v1/family/invitations/accept').set(auth(owner.token)).send({ token: inv.body.token }).expect(400);
    const acc = await h.http.post('/v1/family/invitations/accept').set(auth(other.token)).send({ token: inv.body.token }).expect(200);
    expect(acc.body).toEqual({ ownerName: 'Camille', role: 'co_parent' });
    await h.http.post('/v1/family/invitations/accept').set(auth(other.token)).send({ token: inv.body.token }).expect(400);

    const members = await h.http.get('/v1/family/members').set(auth(owner.token)).expect(200);
    expect(members.body.members).toHaveLength(1);
    const memberships = await h.http.get('/v1/family/members').set(auth(other.token)).expect(200);
    expect(memberships.body.memberships[0].owner.fullName).toBe('Camille');

    // Le plafond est atteint, mais un membre existant peut être mis à jour.
    const blocked = await h.http.post('/v1/family/invitations').set(auth(owner.token)).send({ memberRole: 'grandparent' }).expect(403);
    expect(blocked.body.code).toBe('PLAN_LIMIT_COPARENTS');
    await setFamilyPlan(h, owner.userId, 'family_plus');
    const inv2 = await h.http.post('/v1/family/invitations').set(auth(owner.token)).send({ memberRole: 'grandparent' }).expect(201);
    await h.http.post('/v1/family/invitations/accept').set(auth(other.token)).send({ token: inv2.body.token }).expect(200);
    expect(await h.prisma.familyMember.count()).toBe(1);

    await h.http.delete(`/v1/family/members/${members.body.members[0].id}`).set(auth(owner.token)).expect(200);
    await h.http.delete(`/v1/family/members/${members.body.members[0].id}`).set(auth(other.token)).expect(404);
  });

  it('second parent : suit l’enfant, propose, valide et remet les récompenses, sans gérer le profil', async () => {
    const f = await familyWithChild(h);
    const second = await registerParent(h, 'Alex');
    const outsider = await registerParent(h, 'Sam');
    const as = auth(second.token);
    const activity = await h.http.post('/v1/activities').set(auth(f.parent.token)).send({ title: 'Ranger sa chambre', points: 50 }).expect(201);
    const assigned = await h.http.post(`/v1/children/${f.childId}/activities`).set(auth(f.parent.token)).send({ activityId: activity.body.id }).expect(201);
    await h.http.post(`/v1/child-activities/${assigned.body.id}/submit`).set(auth(f.child.token)).send({ note: 'Fini' });

    // Avant d'accepter l'invitation : rien n'est visible.
    expect((await h.http.get('/v1/children').set(as).expect(200)).body).toEqual([]);
    expect((await h.http.get('/v1/validations').set(as).expect(200)).body).toEqual([]);
    await h.http.post(`/v1/child-activities/${assigned.body.id}/validate`).set(as).send({}).expect(404);

    const inv = await h.http.post('/v1/family/invitations').set(auth(f.parent.token)).send({ memberRole: 'co_parent' }).expect(201);
    await h.http.post('/v1/family/invitations/accept').set(as).send({ token: inv.body.code }).expect(200);

    expect((await h.http.get('/v1/children').set(as).expect(200)).body).toEqual([expect.objectContaining({ id: f.childId })]);
    await h.http.get(`/v1/children/${f.childId}`).set(as).expect(200);
    await h.http.get(`/v1/children/${f.childId}/stats`).set(as).expect(200);
    expect((await h.http.get('/v1/validations').set(as).expect(200)).body).toHaveLength(1);
    const ok = await h.http.post(`/v1/child-activities/${assigned.body.id}/validate`).set(as).send({}).expect(200);
    expect(ok.body.pointsAwarded).toBe(50);
    // L'événement reste rattaché à la famille de l'enfant (objectif familial, offres, emails).
    const event = await h.prisma.outboxEvent.findFirstOrThrow({ where: { type: 'activity.validated' } });
    expect(event.payload).toMatchObject({ parentId: f.parent.userId, childId: f.childId });
    const catalog = await h.http.post('/v1/activities').set(as).send({ title: 'Cuisiner à deux', points: 10 }).expect(201);
    await h.http.post(`/v1/children/${f.childId}/activities`).set(as).send({ activityId: catalog.body.id }).expect(201);

    const reward = await h.http.post('/v1/rewards').set(auth(f.parent.token)).send({ title: 'Soirée jeux', requiredPoints: 20 }).expect(201);
    const req = await h.http.post(`/v1/rewards/${reward.body.id}/request`).set(auth(f.child.token)).expect(201);
    expect((await h.http.get(`/v1/rewards?childId=${f.childId}`).set(as).expect(200)).body).toHaveLength(1);
    expect((await h.http.get('/v1/reward-requests?status=pending').set(as).expect(200)).body).toHaveLength(1);
    await h.http.post(`/v1/reward-requests/${req.body.id}/approve`).set(as).send({}).expect(200);

    // Gestion du profil : réservée au parent qui a créé la famille.
    const denied = await h.http.put(`/v1/children/${f.childId}/pin`).set(as).send({ pin: '1111' }).expect(403);
    expect(denied.body.code).toBe('FAMILY_OWNER_ONLY');
    await h.http.patch(`/v1/children/${f.childId}`).set(as).send({ age: 12 }).expect(403);
    await h.http.delete(`/v1/children/${f.childId}`).set(as).expect(403);
    await h.http.post(`/v1/children/${f.childId}/link-code`).set(as).expect(403);
    await h.http.delete(`/v1/children/${f.childId}/sessions`).set(as).expect(403);
    await h.http.get(`/v1/children/${f.childId}`).set(auth(outsider.token)).expect(404);

    // Révocation : l'accès cesse aussitôt.
    const members = await h.http.get('/v1/family/members').set(auth(f.parent.token)).expect(200);
    await h.http.delete(`/v1/family/members/${members.body.members[0].id}`).set(auth(f.parent.token)).expect(200);
    expect((await h.http.get('/v1/children').set(as).expect(200)).body).toEqual([]);
    await h.http.get(`/v1/children/${f.childId}`).set(as).expect(404);
    await h.http.post(`/v1/child-activities/${assigned.body.id}/reject`).set(as).send({}).expect(404);
  });
});
