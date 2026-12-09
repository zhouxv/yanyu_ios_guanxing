const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sandbox = vm.createContext({});
for (const file of ['shared/equip_data.js', 'shared/equip_auto_optimizer.js',
    'planner/personal-refinement.js', 'planner/personal-planner-core.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', file), 'utf8'), sandbox);
}
const core = sandbox.PersonalEquipmentPlanner;
const refinement = sandbox.PersonalEquipmentRefinement;
const data = sandbox.EQUIP_DATA;
const engine = sandbox.EquipmentAutoOptimizer;
const plain = value => JSON.parse(JSON.stringify(value));

const savedGoals = { version: 2, rows: [
    { part: 8, target: 'atk_add', secondary: 'str', paper: 3439, place: 40520, region: 'str', mud: 320, minimum: 300 },
    { part: 8, target: 'speed_add', secondary: '', paper: 3439, place: 0, region: '', mud: null, minimum: 40 },
    { part: 8, target: 'atk_add', secondary: '', paper: 3439, place: 0, region: '', mud: null, minimum: null },
] };
const groupedGoals = core.loadRows(savedGoals, { 7: '内甲', 8: '戒指' });
assert.equal(groupedGoals.length, 1, 'older flat rows for the same part open as a single part');
assert.deepEqual(plain(groupedGoals[0].goals.map(goal => goal.target)), ['atk_add', 'speed_add', 'atk_add']);
assert.equal(groupedGoals[0].paper, 3439, 'settings shared by legacy rows are kept on the part');
assert.deepEqual(plain(core.expandRows(groupedGoals)), savedGoals.rows, 'every original direction and setting survives migration');

const shared = { version: 3, rows: [
    { part: 8, paper: 3439, place: 40520, region: 'str', secondary: 'speed_add', mud: 320, goals: [
        { target: 'atk_add', minimum: 200 },
        { target: 'speed_add', minimum: 40, region: '', mud: null },
    ] },
    { part: 7, goals: [] },
] };
const restored = core.loadRows(shared, { 7: '内甲', 8: '戒指' });
const [attackJob, speedJob, unrestricted] = core.expandRows(restored);
assert.equal(attackJob.secondary, 'speed_add');
assert.equal(attackJob.region, 'str');
assert.equal(attackJob.mud, 320);
assert.equal(speedJob.secondary, '', 'the same attribute cannot serve as its own tie-breaker');
assert.equal(speedJob.region, '', 'a per-target setting can explicitly remove an inherited region filter');
assert.equal(speedJob.mud, null, 'the per-target budget can use the global limit');
assert.equal(speedJob.place, 40520, 'overriding one condition does not alter other shared conditions');
assert.equal(unrestricted.target, '', 'clearing all specific targets produces the unrestricted ranking');

const allParts = { 1: '拳套', 2: '刀', 3: '剑', 4: '枪棍', 5: '腰带', 6: '护腕', 7: '内甲', 8: '戒指', 9: '挂坠' };
const batch = { version: 4, rows: [
    { group: 'weapons', secondary: 'str', region: 'atk_add', mud: 230, place: 40520,
        goals: [{ target: 'atk_add', minimum: 200 }, { target: 'speed_add', region: 'mp_f' }],
        overrides: { 3: { paper: 3439, region: '', mud: null }, 4: { goals: [] }, 8: { region: 'def_add' } } },
    { group: 'accessories', goals: [] },
    { group: 'armor', goals: [] },
] };
const groupRows = core.loadRows(batch, allParts);
const batchJobs = core.expandRows(groupRows);
assert.deepEqual([...new Set(batchJobs.map(job => job.part))], [1, 2, 3, 4, 8, 9, 7, 6, 5]);
assert.equal(batchJobs.length, 12, 'all group members get the selected directions once');
assert.deepEqual(plain(batchJobs.filter(job => job.part === 1).map(job => [job.target, job.region, job.mud, job.paper])),
    [['atk_add', 'atk_add', 230, 0], ['speed_add', 'mp_f', 230, 0]]);
assert.deepEqual(plain(batchJobs.filter(job => job.part === 3).map(job => [job.target, job.region, job.mud, job.paper])),
    [['atk_add', '', null, 3439], ['speed_add', '', null, 3439]], 'part overrides take precedence over group and goal defaults');
assert.equal(batchJobs.find(job => job.part === 4).target, '', 'the part can explicitly clear the inherited targets');
assert.equal(batchJobs.find(job => job.part === 8).region, '', 'an override cannot affect parts outside its group');
groupRows[0].place = 40600;
assert.equal(core.expandRows(groupRows).find(job => job.part === 3).place, 40600, 'unmodified part fields follow later group changes');
delete groupRows[0].overrides[3];
assert.equal(core.expandRows(groupRows).find(job => job.part === 3).paper, 0, 'reset uses any available blueprint again');

const mixed = core.loadRows({ version: 4, rows: [
    { group: 'accessories', goals: [{ target: 'atk_add' }] }, shared.rows[0],
] }, allParts);
assert.equal(mixed.length, 1, 'a previous individual part becomes an exception when a group already contains it');
assert.deepEqual(plain(core.expandRows(mixed).filter(job => job.part === 8)), plain([attackJob, speedJob]));
assert.equal(core.expandRows(mixed).find(job => job.part === 9).target, 'atk_add');
const batchCatalog = core.catalog(data, engine);
const weaponParts = new Set(core.choices(batchCatalog, { group: 'weapons' }).routes.map(route => route.part));
assert.deepEqual([...weaponParts].sort(), [1, 2, 3, 4], 'group choices use the available routes across all its members');

const attack = core.statParts('atk_add', { atk: 1000 },
    [{ prop: 'atk_add', value: 100 }, { prop: 'def_add', value: 90 }],
    [{ prop: 'atk', value: 69 }, { prop: 'mp_f', value: 8 }]);
assert.deepEqual(plain(attack), { base: 1000, refine: 100, region: 69, total: 1169, percent: false });
assert.equal(core.propertyMatches([{ prop: 'atk', value: 69 }], 'atk_add'), true);
assert.equal(core.propertyMatches([{ prop: 'atk_add', value: 100 }], 'mp_f'), false);
assert.equal(core.statParts('dmg_off', {}, [{ prop: 'dmg_off', value: 0.0249 }],
    [{ prop: 'dmg_off', value: 0.015 }]).total, 3.9);

const purpleBase = core.baseAfterUpgrade({}, { upgraded: true, equip: { id: 5219, color: 4 } }, data);
assert.equal(purpleBase.def, 3110);
assert.equal(core.baseAfterUpgrade({}, { upgraded: true, equip: { id: 5219, color: 3 } }, data).def, 3081);

const costs = core.costSummary(
    { silver: 6000, materials: [{ id: 21, name: '甲', amount: 3 }] },
    { silver: 3000, materials: [{ id: 8801, name: '连金泥', amount: 10 }, { id: 3026, name: '昆吾石', amount: 120 }] },
    { silver: 1000, lianjin: 5, mainMaterial: { id: 3026, name: '昆吾石' }, mainAmount: 25 },
);
assert.deepEqual(plain(costs.total), {
    silver: 10000, mud: 15, materials: [{ id: 21, name: '甲', amount: 3 }, { id: 3026, name: '昆吾石', amount: 145 }],
});
assert.deepEqual([costs.craft.mud, costs.upgrade.mud, costs.refinement.mud], [0, 10, 5]);
const withAttachment = { stat: attack, secondary: { total: 12 }, cost: costs };
const extraRefinement = { stat: { total: 1170 }, secondary: { total: 8 }, cost: { total: { silver: 9950, mud: 20 } } };
assert.ok(core.sortResults(extraRefinement, withAttachment, 'attribute') < 0,
    'higher final attack wins despite the other item having regional attack and higher secondary stat');
assert.ok(core.sortResults(withAttachment, { ...extraRefinement, stat: attack }, 'attribute') < 0);
assert.ok(core.sortResults(withAttachment, extraRefinement, 'mud') < 0);
assert.ok(core.sortResults(withAttachment, extraRefinement, 'silver') > 0);

function mockRefinement(equip, flags) {
    const state = { ...equip, exts: equip.exts.slice(), xilian_marks: [...equip.xilian_marks] };
    const items = flags.map((accepted, index) => {
        const number = state.XLNumber + 1;
        const boosted = !state.exts.some(line => line?.value > 0 && line.value < 55);
        const patterns = [
            { slot: 3, prop: 'atk_add', value: 50 },
            { slot: 1, prop: 'atk_add', value: 60 },
            { slot: 2, prop: 'atk_add', value: 55 },
            { slot: 1, prop: 'atk_add', value: boosted ? 120 : 60 },
            { slot: 2, prop: 'atk_add', value: boosted ? 90 : 55 },
            { slot: 3, prop: 'speed_add', value: 35 },
        ];
        const { slot, prop, value } = patterns[number - 1] || { slot: 1, prop: 'mp_f', value: 1 };
        const line = { prop, value };
        const cost_mult = 2 ** state.xilian_marks.length;
        if (accepted) {
            state.exts[slot - 1] = line;
            if (!state.xilian_marks.includes(slot)) state.xilian_marks.push(slot);
        }
        state.XLNumber = number;
        return { index: index + 1, cost_mult, accepted, slot, prop: line };
    });
    return { items, equip: state };
}

const trialEquip = { id: 5219, name: '复验装备', typ: 7, color: 4, need_lv: 100, S: 123, CZSeed: 1234,
    XLNumber: 0, exts: Array.from({ length: 3 }, () => ({ prop: 'hp_add', value: 200 })), xilian_marks: [] };
const refinementEngine = { ...engine,
    analyzeRefinement: () => ({ plan: { accepts: [{ index: 1 }, { index: 2 }, { index: 3 }] } }) };
const options = refinement.findRoutes(refinementEngine, { xilianPlan: mockRefinement }, data, trialEquip, ['atk_add'], 12, ['atk_add']);
const measured = options.map(option => core.statParts('atk_add', {}, option.exts, []).total);
assert.ok(measured.includes(165));
assert.equal(Math.max(...measured), 210, 'two higher attack rolls outrank three low rolls');
const strongest = options[measured.indexOf(210)];
assert.deepEqual(plain(strongest.steps.map(step => step.index)), [4, 5]);
assert.equal(strongest.cost.lianjin, 6);
const combinations = refinement.findRoutes(refinementEngine, { xilianPlan: mockRefinement }, data,
    trialEquip, ['atk_add', 'speed_add'], 12, ['atk_add', 'speed_add']);
assert.ok(combinations.some(plan => plain(plan.steps.map(step => step.index)).join(',') === '4,5,6' &&
    core.statParts('atk_add', {}, plan.exts, []).total === 210 &&
    core.statParts('speed_add', {}, plan.exts, []).total === 35),
'two targets must come from a single replayed set of kept rolls');

async function main() {
    const model = core.catalog(data, {
        ...engine, analyzeRefinement: () => ({ plan: { accepts: [{ index: 1, slot: 1 }, { index: 3, slot: 2 }] } }),
    });
    const city = model.branches.find(branch => branch.paperId === 3439 && branch.location === '铸剑山庄');
    const fist = model.branches.find(branch => branch.paperId === 2581 && branch.location === '铸剑山庄');
    assert.ok(core.choices(model, { part: 3 }).targets.some(([prop]) => prop === 'atk_add'));
    assert.ok(!core.choices(model, { part: 7 }).regions.some(([prop]) => prop === 'atk_add'));

    const make = route => {
        const paper = data.papers[route.select_id];
        const equip = data.equipment[paper.dz_equip];
        return { equip_id: equip.id, color: 4, S: 987, CZSeed: 12345678, base: equip.base, exts: [] };
    };
    let current = { key: 'previous' };
    const states = [];
    const bridge = {
        getMakeState: () => current,
        setMakeState(value) { current = value; },
        makePreview(route, count) {
            assert.equal(count, 30);
            states.push(current.key);
            const raw = make(route);
            if (route.select_id === fist.paperId) {
                return { items: [4, 29].map(index => ({ ...raw, index, region: [{ prop: 'atk', value: 69 }],
                    exts: [{ prop: 'dmg_off', value: 0.01 }, { prop: 'speed_add', value: 63 }, { prop: 'speed_add', value: 46 }] })) };
            }
            return { items: [
                { ...raw, index: 1, region: [{ prop: 'mp_f', value: 10 }],
                    exts: [{ prop: 'atk_add', value: 326 }, { prop: 'mp_back', value: 1 }] },
                { ...raw, index: 2, region: [{ prop: 'atk', value: 69 }, { prop: 'str', value: 8 }] },
                { ...raw, index: 3, region: [{ prop: 'mp_f', value: 10 }], exts: [{ prop: 'atk_add', value: 260 }] },
            ] };
        },
        xilianPlan(equip, flags) {
            const exts = equip.exts.slice();
            const items = flags.map((accepted, index) => {
                const slot = index === 0 ? 1 : 2;
                const prop = index < 3 ? { prop: 'atk_add', value: index === 0 ? 185 : 153 } :
                    { prop: 'hp_add', value: 1 };
                if (accepted) exts[slot - 1] = prop;
                return { index: index + 1, cost_mult: index === 0 ? 1 : 2, accepted, slot, prop };
            });
            return { items, equip: { exts } };
        },
    };
    const ringJob = { part: city.part, target: 'atk_add', secondary: 'str', paper: city.paperId, place: city.npcId };
    const rows = [
        { ...ringJob, region: 'atk_add', mud: 40 },
        { part: fist.part, target: 'atk_add', region: 'atk_add', paper: fist.paperId, place: fist.npcId },
        // An older saved plan may still contain the former secondary minimum.
        { ...ringJob, secondaryMinimum: 99, mud: 10 },
        { ...ringJob, target: '', secondary: '', mud: 10 },
        { ...ringJob, target: 'mp_back', secondary: '', mud: 10 },
    ];
    const found = await core.plan(model, bridge, { key: 'archive' }, rows, {
        count: 30, mud: 200, cancelled: () => false, progress() {}, yieldControl: () => Promise.resolve(),
    });
    assert.deepEqual(states, ['archive', 'archive']);
    assert.equal(current.key, 'previous');
    assert.equal(found[1].results.length, 0, '1149 base plus regional attack never qualifies without an attack affix');
    const cheapest = core.resultCards(found[0].results, {}, 'mud', true)[0].primary;
    assert.equal(cheapest.craftIndex, 2);
    assert.equal(cheapest.cost.craft.materials.find(item => item.id === city.paperId).amount, 2);
    assert.equal(cheapest.stat.total, 407);
    assert.equal(cheapest.secondary.total, 8);
    assert.equal(cheapest.cost.total.mud, 13);
    assert.deepEqual(plain(cheapest.steps.map(step => step.index)), [1, 2]);
    assert.ok(found[0].results.every(route => route.stat.refine > 0 && route.rating.finalScore >= 91),
        'an earlier stop cannot drop below the grade gate just to save mud');
    const [natural] = found[2].results;
    assert.equal(found[2].results.length, 1, 'the lower-scoring attack affix is excluded');
    assert.equal(natural.rating.grade, '极品');
    assert.equal(natural.secondary.total, 0, 'a missing secondary stays optional');
    assert.equal(natural.cost.refinement.mud, 0, 'a strong natural affix can be kept without refining');
    assert.equal(found[3].results[0].rating.prop, 'atk_add', 'an unrated special line cannot hide a rated affix');
    assert.equal(found[4].results.length, 0, '聚气 alone is not assigned a premium grade');

    const equivalent = { ...cheapest, craftKey: 'later', craftIndex: 29,
        cost: { total: { ...cheapest.cost.total, silver: cheapest.cost.total.silver + 1000 } } };
    const sameCraft = { ...cheapest, prop: 'speed_add', secondaryProp: '', secondary: null, stat: { total: 220 },
        exts: [{ prop: 'speed_add', value: 220 }],
        rating: { prop: 'speed_add', grade: '神器', finalScore: 99 } };
    const premiumPath = { ...cheapest, rating: { ...cheapest.rating, grade: '极品', finalScore: 93 },
        exts: [{ prop: 'atk_add', value: 320 }], stat: { ...cheapest.stat, total: 389 },
        cost: { total: { ...cheapest.cost.total, silver: cheapest.cost.total.silver - 1000 } } };
    const fixture = [natural, equivalent, cheapest, sameCraft, premiumPath];

    const attackOnly = { part: 8, target: 'atk_add', region: 'atk_add' };
    const attackCards = core.resultCards(fixture, attackOnly, 'attribute', true);
    assert.equal(attackCards.length, 1, 'physical repeats and equivalent later crafts lead with one result');
    assert.equal(attackCards[0].primary, cheapest);
    assert.ok(attackCards[0].alternatives.includes(equivalent), 'other matching routes can be expanded');
    assert.equal(core.resultCards(fixture, attackOnly, 'silver', true)[0].primary, premiumPath);
    assert.equal(core.resultCards(fixture, { ...attackOnly, grade: 'artifact' }, 'silver', true)[0].primary, cheapest);
    const speedCards = core.resultCards(fixture, { affix: 'speed_add', region: 'atk_add' }, 'score', false);
    assert.equal(speedCards.length, 1);
    assert.equal(speedCards[0].primary, sameCraft, 'actual affix filtering occurs before choosing a displayed route');
    const mixedCards = core.resultCards([cheapest, sameCraft], {}, 'score', false);
    assert.equal(mixedCards.length, 1, 'one craft qualifying under different targets is shown once');
    assert.equal(mixedCards[0].primary, sameCraft, 'scores compare across different stat units');
    assert.equal(core.resultCards(fixture, { part: 1, target: 'atk_add' }, 'attribute', true).length, 0);
    console.log('personal equipment planner regression tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
