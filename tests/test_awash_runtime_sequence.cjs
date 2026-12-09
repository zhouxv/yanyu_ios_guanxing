/* Exercise the desktop AWASH runtime and its production request. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {loadAWash} = require('../awash/context');
const {normalizeRoleStats} = require('../awash/role_stats');
const {toWasmState} = require('../awash/initial_route_search');
const shared = path.resolve(__dirname, '../web/shared');

const context = loadAWash();
const role = {ID: 1, BornTalent: {ID: 285}, Level: 100, Sex: 1, ZiZhi: 154,
    BornCon: 54, Talents: [], Equips: [], Taolus: [], Neis: [], Qings: [],
    LifeSkills: [], LifeProps: [], HeDaoSkill: [], JingMais: []};
assert.ok(context.WashRoleContext, 'the desktop search worker must load dynamic attributes');
const engine = new context.WashSourceEngine.Engine(context.TALENT_DATA, {
    role_id: 1, role_raw: role, role_stats: {con: 54}, zizhi: 154,
    global_vars: {talent_MuRenYinJi: 1},
});
assert.equal(engine.allowedForState({talents: []}).has(239), false);
assert.equal(engine.allowedForState({talents: [252]}).has(239), true,
    '青龙白虎 must dynamically unlock 五蕴皆空 in the desktop runtime');

const raw = {role_id: 1, role_raw: role, role_stats: {con: 1},
    talents: [{id: 252, locked: false}]};
const before = JSON.stringify(raw);
assert.equal(normalizeRoleStats(raw, context).role_stats.con, 54,
    'candidate baseline uses full role model without washable talent bonuses');
assert.equal(toWasmState(raw).role_stats.con, 54);
assert.equal(JSON.stringify(raw), before, 'normalizing search attributes must not change the save');


const companion = {role_id: 10057, role_raw: role, role_stats: {con: 58}};
assert.equal(normalizeRoleStats(companion), companion,
    'protagonist-specific normalization must not change companion rules');

// Keep private saves outside the repository. Optional real-save regression:
// node tests/test_awash_runtime_sequence.cjs /path/to/潘王.json
if (process.argv[2]) {
    const save = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
    vm.runInContext(fs.readFileSync(path.join(shared, 'auto_wash2_model.js'), 'utf8'), context);
    const raw = context.AutoWash2Model.snapshot(save, save.MainRole);
    const engine = new context.WashSourceEngine.Engine(context.TALENT_DATA, raw,
        {advancePerDraw: true});
    let state = engine.initialState(raw);
    for (let i = 0; i < 82; i++) state = engine.wash(state, []).state;
    assert.deepEqual(Array.from(state.talents, id => context.TALENT_DATA[id].name),
        ['味同鸡肋', '浑身是胆', '梅花六步', '初生牛犊']);
    raw.talents.forEach(t => { t.locked = false; });
    assert.equal(toWasmState(raw).role_stats.con, 71,
        'native candidates must include equipment and other full-model attribute bonuses');
    require('../awash/fixed_chain_initial_route').findInitialRoutes(raw, [271, 272, 250],
        {horizon: 2000, topN: 6}).then(async routes => {
        assert.ok(routes.length, 'the real save must produce a fully verified 金顶混 route');
        assert.equal(routes[0].pills, 1814);
        assert.equal(routes[0].replay.ok, true);
        const replay = context.WashSearchV2.replay(raw, [271, 272, 250], routes[0].steps, true);
        assert.equal(replay.ok, true);
        assert.equal(replay.pills, 1814);
        console.log('Real save: 金顶混 1814 pills, complete route replay passed');
        const options = {budget: 1000000, concurrency: 2, horizon: 2000,
            earlyReturnOnRoute: true, pityQuality: true, seedQuality: true,
            stopOnFirstRoute: true, incumbentMaxRuntimeMs: 120000,
            infiniteOptions: {nMax: 100, count: 30},
            frontierOptions: {intervalSeeder: true, boundaryLanding: false,
                maxStates: 300000, maxRounds: 0, maxWashes: 700, maxJump: 600,
                allowLongLock: true, chainLimit: 15, legacyMaxStates: 200, legacyMaxRounds: 1},
            limits: {maxRuntimeMs: 600000, maxExpandedNodes: 500000,
                maxWashSteps: 2000000, maxUniqueStates: 300000},
            runtime: {beamWidth: 150, chainBeamWidth: 24, maxDepth: 150,
                maxRunWashes: 1000, maxPolicyWashes: 300000}};
        const started = Date.now();
        const result = await require('../awash/solve').solveJoint(raw, [271, 272, 250], options);
        assert.equal(result.ok, true);
        assert.equal(result.route.pills, 1814);
        assert.equal(result.stopReason, 'corrected-pool-first-verified-route');
        assert.ok(result.route.steps.every(step => step.after),
            'the returned route must retain all visible step states');
        console.log('Desktop production request: 1814 pills in ' + (Date.now() - started) + ' ms');
    }).catch(error => { console.error(error); process.exitCode = 1; });
}
console.log('AWASH runtime dynamic-attribute regression passed');
