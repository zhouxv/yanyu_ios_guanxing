(function (root) {
    'use strict';

    const BASE_ALIASES = {
        atk: 'atk_add', hit: 'hit_add', def: 'def_add', hp: 'hp_add', speed: 'speed_add',
        dodge: 'dodge_add', parry: 'parry_add', neijin: 'neij', gq_base: 'gangqi',
    };
    const PERCENT = new Set(['dmg_off', 'dmg_ref', 'def_ign', 'atk_extend', 'sword_add', 'unarmed_add',
        'blade_add', 'stick_add', 'blood', 'po_parry', 'po_dodge', 'xx_prob', 'xx_crit']);
    // Saved level-100 blue and purple pieces use 107% and 108% of the new base.
    const UPGRADED_BASE_PERCENT = { 3: 107, 4: 108 };
    const MUD = 8801;
    const CONFIG_VERSION = 4;
    const PART_GROUPS = {
        weapons: { name: '武器', parts: [1, 2, 3, 4] },
        accessories: { name: '饰品', parts: [8, 9] },
        armor: { name: '防具', parts: [7, 6, 5] },
    };

    function propKey(prop) {
        return BASE_ALIASES[prop] || prop;
    }

    function displayedValue(prop, value) {
        return PERCENT.has(propKey(prop)) ? Math.floor(value * 1000 + 0.001) / 10 : Number(value) || 0;
    }

    function nextEquipment(equip, data) {
        return data.equipment[equip.equ_next] || equip;
    }

    function catalog(data, engine) {
        const paperIds = new Set(engine.AUTO_PAPER_IDS);
        const branches = engine.sortedCraftsmen(data).flatMap(npc =>
            engine.papersForCraftsman(data, npc.id)
                .filter(({ paper }) => paperIds.has(paper.id))
                .map(({ paper }) => {
                    const equip = data.equipment[paper.dz_equip];
                    return { part: equip.type, npcId: npc.id, paperId: paper.id,
                        location: npc.place || npc.name, paperName: paper.name, equip, npc };
                }));
        return { data, engine, branches };
    }

    function choices(model, row) {
        const parts = PART_GROUPS[row.group]?.parts || [row.part];
        const forPart = model.branches.filter(branch => parts.includes(branch.part));
        const forPaper = forPart.filter(branch => !row.paper || branch.paperId === row.paper);
        const routes = forPaper.filter(branch => !row.place || branch.npcId === row.place);
        const properties = new Set();
        const regions = new Set();
        for (const route of routes) {
            const finished = nextEquipment(route.equip, model.data);
            Object.keys(finished.base || {}).forEach(prop => properties.add(propKey(prop)));
            model.engine.supportedTargetProperties(route.equip, model.data, model.engine.TARGET_PROPERTIES)
                .forEach(prop => properties.add(prop));
            for (const entries of [route.npc.tx, route.npc.tx2]) {
                for (const [prop] of entries || []) {
                    if (prop) {
                        regions.add(propKey(prop));
                        properties.add(propKey(prop));
                    }
                }
            }
        }
        const namedProps = values => Array.from(values, value => [value, model.data.propNames[value] || value])
            .sort((a, b) => a[1].localeCompare(b[1], 'zh'));
        return {
            papers: [...new Map(forPart.map(branch => [branch.paperId, branch.paperName]))],
            places: [...new Map(forPaper.map(branch => [branch.npcId, branch.location]))],
            targets: namedProps(properties),
            regions: namedProps(regions),
            routes,
        };
    }

    function propertyMatches(list, prop) {
        return !prop || (list || []).some(item => propKey(item.prop) === prop && Number(item.value) > 0);
    }

    function baseAfterUpgrade(raw, upgrade, data) {
        if (!upgrade.upgraded) return raw.base || {};
        const config = data.equipment[upgrade.equip.id];
        const percent = UPGRADED_BASE_PERCENT[upgrade.equip.color];
        return Object.fromEntries(Object.entries(config.base || {})
            .map(([prop, value]) => [prop, Math.floor(value * percent / 100)]));
    }

    function statParts(prop, base, exts, region) {
        const sum = list => list.reduce((total, item) =>
            total + (propKey(item?.prop) === prop ? displayedValue(item.prop, item.value) : 0), 0);
        const baseValue = sum(Object.entries(base).map(([key, value]) => ({ prop: key, value })));
        const refine = sum(exts);
        const attached = sum(region);
        const total = Math.round((baseValue + refine + attached) * 1000) / 1000;
        return { base: baseValue, refine, region: attached, total, percent: PERCENT.has(prop) };
    }

    function mergeMaterials(entries) {
        const items = new Map();
        for (const material of entries) {
            if (!(material.amount > 0)) continue;
            const key = material.id || material.name;
            const existing = items.get(key);
            items.set(key, { ...material, amount: material.amount + (existing ? existing.amount : 0) });
        }
        return [...items.values()];
    }

    function stageCost(cost = {}) {
        const materials = [...(cost.materials || [])];
        if (cost.mainMaterial) materials.push({ ...cost.mainMaterial, amount: cost.mainAmount });
        const isMud = material => Number(material.id) === MUD || material.name === '连金泥';
        const mud = cost.lianjin ?? materials.reduce((sum, material) =>
            sum + (isMud(material) ? material.amount : 0), 0);
        return { silver: cost.silver || 0, mud, materials: mergeMaterials(materials.filter(item => !isMud(item))) };
    }

    function costSummary(craft, upgrade, refinement) {
        const stages = [craft, upgrade, refinement].map(cost => stageCost(cost || {}));
        return {
            craft: stages[0], upgrade: stages[1], refinement: stages[2],
            total: {
                silver: stages.reduce((sum, cost) => sum + cost.silver, 0),
                mud: stages.reduce((sum, cost) => sum + cost.mud, 0),
                materials: mergeMaterials(stages.flatMap(cost => cost.materials)),
            },
        };
    }

    function sortResults(a, b, order, singleTarget = true) {
        const mud = a.cost.total.mud - b.cost.total.mud;
        const silver = a.cost.total.silver - b.cost.total.silver;
        const score = (b.rating?.finalScore || 0) - (a.rating?.finalScore || 0);
        const attribute = singleTarget && a.stat && b.stat ?
            b.stat.total - a.stat.total || (b.secondary?.total || 0) - (a.secondary?.total || 0) : score;
        const rank = order === 'silver' ? silver || mud || attribute :
            order === 'mud' ? mud || silver || attribute :
            order === 'score' ? score || mud || silver : attribute || mud || silver;
        return rank || a.craftIndex - b.craftIndex || a.attempts - b.attempts || a.location.localeCompare(b.location, 'zh');
    }

    function meetsTarget(stat, minimum) {
        return !stat || (stat.refine > 0 && stat.total > 0 && stat.total >= (minimum ?? 0));
    }

    function premium(rating) {
        return rating.grade === '极品' || rating.grade === '神器';
    }

    function qualifiedRating(model, equip, plan, region, target) {
        const totals = new Map();
        for (const item of plan.exts.filter(Boolean)) {
            const prop = propKey(item.prop);
            totals.set(prop, (totals.get(prop) || 0) + (Number(item.value) || 0));
        }
        let best = null;
        for (const [prop, rolled] of totals) {
            if ((target && prop !== target) || rolled <= 0) continue;
            const rating = model.engine.scoreEquipmentRefinement(model.data, equip.id, prop, rolled, region);
            if (premium(rating) && (!best || rating.finalScore > best.finalScore)) best = { ...rating, prop };
        }
        return best;
    }

    function plansFor(model, bridge, row, equip, budget, cache) {
        const config = model.data.equipment[equip.id];
        const allowed = model.engine.supportedTargetProperties(config, model.data, model.engine.TARGET_PROPERTIES);
        const requested = [row.target, row.secondary].filter(Boolean);
        if (row.target && !allowed.includes(row.target) && !propertyMatches(equip.exts, row.target)) return [];
        const props = requested.length ? requested.filter(prop => allowed.includes(prop)) : allowed;
        const { id, color, S, CZSeed, exts } = equip;
        const key = JSON.stringify([id, color, S, CZSeed, exts, budget, props, requested]);
        if (!cache.has(key)) {
            const plans = PersonalEquipmentRefinement.findRoutes(
                model.engine, bridge, model.data, equip, props, budget, requested);
            if (cache.size >= 512) cache.delete(cache.keys().next().value);
            cache.set(key, plans.map(({ exts, attempts, steps, cost }) => ({ exts, attempts, steps, cost })));
        }
        return cache.get(key);
    }

    function qualifiedRoutes(model, bridge, row, route, raw, budget, cache) {
        const original = model.engine.makeResultToEquip(raw, model.data, route.paperId);
        const upgrade = model.engine.upgradeEquip(original, model.data);
        const refinementBudget = budget - stageCost(upgrade.cost || {}).mud;
        if (refinementBudget < 0) return [];
        const base = baseAfterUpgrade(raw, upgrade, model.data);
        const region = raw.region || [];
        const craftKey = [route.npcId, route.paperId, raw.index].join(':');
        const results = [];
        let craft;
        for (const plan of plansFor(model, bridge, row, upgrade.equip, refinementBudget, cache)) {
            const stat = row.target ? statParts(row.target, base, plan.exts, region) : null;
            if (!meetsTarget(stat, row.minimum)) continue;
            const rating = qualifiedRating(model, upgrade.equip, plan, region, row.target);
            if (!rating) continue;
            craft ??= model.engine.craftCost(route, raw.index, model.data);
            const secondary = row.secondary ? statParts(row.secondary, base, plan.exts, region) : null;
            results.push({
                craftKey, part: row.part, npcId: route.npcId, paperId: route.paperId, equipId: upgrade.equip.id,
                name: upgrade.equip.name, color: raw.color, location: route.location,
                paperName: route.paperName, craftIndex: raw.index, prop: row.target, secondaryProp: row.secondary,
                region, exts: plan.exts, stat, secondary, rating,
                cost: costSummary(craft, upgrade.cost, plan.cost),
                steps: plan.steps, attempts: plan.attempts,
                upgradeFrom: upgrade.upgraded ? original.need_lv : null, level: upgrade.equip.need_lv,
            });
        }
        return results;
    }

    function previewBranch(model, bridge, startState, route, count) {
        const restore = bridge.getMakeState() || startState;
        try {
            bridge.setMakeState(startState);
            const response = bridge.makePreview(model.engine.buildMakeRequest(route, model.data), count);
            if (response.error) throw new Error(response.error);
            return response.items.filter(item => item.color === 3 || item.color === 4);
        } finally {
            bridge.setMakeState(restore);
        }
    }

    async function plan(model, bridge, startState, rows, options) {
        const groups = rows.map(row => ({ row, results: [], routes: choices(model, row).routes }));
        const previews = new Map();
        const refinements = new Map();
        const total = groups.reduce((sum, group) => sum + group.routes.length, 0);
        let completed = 0;
        for (const group of groups) {
            const { row } = group;
            for (const route of group.routes) {
                if (options.cancelled()) return groups;
                options.progress(completed, total, route, row);
                await options.yieldControl();
                const routeKey = route.npcId + ':' + route.paperId;
                if (!previews.has(routeKey)) {
                    previews.set(routeKey, previewBranch(model, bridge, startState, route, options.count));
                }
                const candidates = previews.get(routeKey).filter(raw => propertyMatches(raw.region, row.region));
                for (const [index, raw] of candidates.entries()) {
                    if (index > 0 && index % 6 === 0) await options.yieldControl();
                    if (options.cancelled()) return groups;
                    const qualified = qualifiedRoutes(model, bridge, row, route, raw, row.mud || options.mud, refinements);
                    group.results.push(...qualified);
                }
                completed += 1;
            }
        }
        if (!options.cancelled()) options.progress(completed, total);
        return groups;
    }


    function lineSignature(lines) {
        return lines.filter(Boolean).map(item => propKey(item.prop) + ':' + item.value).sort().join('|');
    }

    function outcomeKey(routes, singleTarget) {
        const route = routes[0];
        const attributes = singleTarget ? [route.prop, route.stat?.total, route.secondaryProp, route.secondary?.total] :
            [...new Set(routes.map(item => JSON.stringify([item.prop, item.secondaryProp, lineSignature(item.exts)])))].sort();
        return JSON.stringify([route.part, route.npcId, route.paperId, route.equipId, route.color,
            lineSignature(route.region), attributes]);
    }

    function resultCards(routes, filters, order, singleTarget) {
        const matches = routes.filter(route => premium(route.rating) &&
            (!filters.part || route.part === filters.part) &&
            (filters.target == null || route.prop === filters.target) &&
            propertyMatches(route.exts, filters.affix) && propertyMatches(route.region, filters.region) &&
            (filters.grade !== 'artifact' || route.rating.grade === '神器'));
        matches.sort((a, b) => sortResults(a, b, order, singleTarget));

        const byCraft = new Map();
        for (const route of matches) {
            if (!byCraft.has(route.craftKey)) byCraft.set(route.craftKey, { routes: [], seen: new Set() });
            const craft = byCraft.get(route.craftKey);
            const key = JSON.stringify([route.prop, route.secondaryProp, lineSignature(route.exts),
                route.cost.total.mud, route.cost.total.silver]);
            if (craft.seen.has(key)) continue;
            craft.seen.add(key);
            craft.routes.push(route);
        }

        // Keep the best ranked route visible; retain other qualifying paths in its details.
        const byOutcome = new Map();
        for (const craft of byCraft.values()) {
            const [primary, ...alternatives] = craft.routes;
            const key = outcomeKey(craft.routes, singleTarget);
            if (byOutcome.has(key)) byOutcome.get(key).alternatives.push(...craft.routes);
            else byOutcome.set(key, { primary, alternatives });
        }
        return [...byOutcome.values()];
    }

    const SHARED_SETTINGS = { secondary: '', region: '', paper: 0, place: 0, mud: null };

    function settingsOf(entry) {
        return {
            secondary: typeof entry.secondary === 'string' ? entry.secondary : '',
            region: typeof entry.region === 'string' ? entry.region : '',
            paper: Number(entry.paper) || 0,
            place: Number(entry.place) || 0,
            mud: Number(entry.mud) || null,
        };
    }

    function goalOf(entry) {
        const goal = {
            target: typeof entry.target === 'string' ? entry.target : '',
            minimum: Number(entry.minimum) || null,
        };
        const options = settingsOf(entry);
        for (const key of Object.keys(SHARED_SETTINGS)) {
            if (Object.hasOwn(entry, key)) goal[key] = options[key];
        }
        return goal;
    }

    function effectiveGoal(row, goal) {
        const settings = settingsOf(row);
        for (const key of Object.keys(SHARED_SETTINGS)) {
            if (Object.hasOwn(goal, key)) settings[key] = goal[key];
        }
        const target = goal.target || '';
        if (!target || settings.secondary === target) settings.secondary = '';
        return { part: row.part, target, minimum: target ? goal.minimum ?? null : null, ...settings };
    }

    function memberRow(group, part) {
        const override = group.overrides[part] || {};
        // An explicit part setting also takes precedence over that setting on an inherited goal.
        const goals = override.goals ?? group.goals.map(goal =>
            Object.fromEntries(Object.entries(goal).filter(([key]) => !Object.hasOwn(override, key))));
        return { part, ...settingsOf({ ...group, paper: 0, ...override }), goals };
    }

    function expandRows(rows) {
        return rows.flatMap(row => {
            const members = row.group ? PART_GROUPS[row.group].parts.map(part => memberRow(row, part)) : [row];
            return members.filter(member => member.part).flatMap(member => {
                const goals = member.goals.length ? member.goals : [{}];
                return goals.map(goal => effectiveGoal(member, goal));
            });
        });
    }

    function goalsOf(entry) {
        return Array.isArray(entry.goals) ? entry.goals.filter(goal => goal && typeof goal === 'object').map(goalOf) : [];
    }

    function partOverride(entry) {
        const settings = settingsOf(entry);
        const override = {};
        for (const key of Object.keys(settings)) {
            if (Object.hasOwn(entry, key)) override[key] = settings[key];
        }
        if (Array.isArray(entry.goals)) override.goals = goalsOf(entry);
        return override;
    }

    function loadGroup(group, entry) {
        const overrides = {};
        for (const part of PART_GROUPS[group].parts) {
            const override = entry.overrides?.[part];
            if (override && typeof override === 'object') {
                const conditions = partOverride(override);
                if (Object.keys(conditions).length) overrides[part] = conditions;
            }
        }
        const goals = goalsOf(entry).map(({ paper, ...goal }) => goal);
        return { group, ...settingsOf(entry), paper: 0, goals, overrides };
    }

    function loadPart(part, entries, version) {
        if (version >= 3 && entries.length === 1) {
            const entry = entries[0];
            return { part, ...settingsOf(entry), goals: goalsOf(entry) };
        }

        // Convert flat legacy routes, preserving different conditions under a shared equipment part.
        const routes = version >= 3 ? expandRows(entries.map(entry => loadPart(part, [entry], version))) : entries;
        const options = routes.map(settingsOf);
        const shared = { ...SHARED_SETTINGS };
        for (const key of Object.keys(shared)) {
            if (options.every(entry => entry[key] === options[0][key])) shared[key] = options[0][key];
        }
        const goals = routes.map((route, index) => {
            const goal = goalOf(route);
            for (const key of Object.keys(shared)) {
                if (options[index][key] === shared[key]) delete goal[key];
            }
            return goal;
        });
        return { part, ...shared, goals };
    }

    function loadRows(config, partNames) {
        if (![1, 2, 3, CONFIG_VERSION].includes(config?.version) || !Array.isArray(config.rows)) return [];
        const scopes = new Map();
        for (const entry of config.rows) {
            const group = config.version === CONFIG_VERSION && Object.hasOwn(PART_GROUPS, entry?.group) ? entry.group : '';
            const scope = group || Number(entry?.part);
            if (!group && !Object.hasOwn(partNames, scope)) continue;
            if (!scopes.has(scope)) scopes.set(scope, []);
            scopes.get(scope).push(entry);
        }
        const rows = [...scopes].map(([scope, entries]) => typeof scope === 'string' ?
            loadGroup(scope, entries[0]) : loadPart(scope, entries, config.version));
        const groupedParts = new Map(rows.filter(row => row.group)
            .flatMap(row => PART_GROUPS[row.group].parts.map(part => [part, row])));
        return rows.filter(row => {
            const owner = groupedParts.get(row.part);
            if (!owner) return true;
            owner.overrides[row.part] ??= partOverride(row);
            return false;
        });
    }

    root.PersonalEquipmentPlanner = {
        CONFIG_VERSION, PART_GROUPS, memberRow, partOverride,
        catalog, choices, propKey, displayedValue, propertyMatches, baseAfterUpgrade, statParts,
        costSummary, sortResults, plan, resultCards, effectiveGoal, expandRows, loadRows, isPercent: prop => PERCENT.has(propKey(prop)),
    };
})(typeof window !== 'undefined' ? window : globalThis);
