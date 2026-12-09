(function (root) {
    'use strict';

    const MAX_EXPANSIONS = 12;

    function acceptedPlan(engine, bridge, data, initial, indices, budget) {
        const attempts = indices[indices.length - 1];
        const flags = Array(attempts).fill(false);
        for (const index of indices) flags[index - 1] = true;
        const replay = bridge.xilianPlan(engine.toWasmEquip(initial), flags);
        if (replay.error || replay.items?.length !== attempts || !replay.equip) {
            throw new Error(replay.error || '精炼路线复验失败。');
        }
        const kept = replay.items.filter(item => item.accepted);
        if (kept.length !== indices.length || kept.some((item, i) => item.index !== indices[i] || !item.prop)) {
            throw new Error('精炼保留位置与复验结果不一致。');
        }
        const cost = engine.refinementCost(initial, replay.items, attempts, data, indices);
        if (cost.lianjin > budget) return null;
        return {
            equip: replay.equip,
            exts: replay.equip.exts || [],
            steps: kept.map(item => ({ index: item.index, slot: item.slot, ...item.prop })),
            attempts,
            cost,
        };
    }

    function openings(bridge, engine, state, props, budget) {
        const remaining = budget - (state.cost?.lianjin || 0);
        if (remaining <= 0) return [];
        const preview = bridge.xilianPlan(engine.toWasmEquip(state.equip), Array(remaining).fill(false));
        if (preview.error) throw new Error(preview.error);
        const bySlot = new Map();
        let mud = 0;
        for (const roll of preview.items) {
            mud += Math.max(1, Number(roll.cost_mult) || 1);
            if (mud > remaining) break;
            if (!props.includes(roll.prop?.prop) || !(roll.prop.value > 0)) continue;
            const key = roll.slot + ':' + roll.prop.prop;
            if (!bySlot.has(key)) bySlot.set(key, { first: roll, strongest: roll, middle: null });
            const choice = bySlot.get(key);
            if (roll.prop.value > choice.strongest.prop.value) choice.strongest = roll;
            if (mud <= remaining / 2 && (!choice.middle || roll.prop.value > choice.middle.prop.value)) {
                choice.middle = roll;
            }
        }
        return [...new Set([...bySlot.values()].flatMap(group =>
            [group.first, group.middle, group.strongest].filter(Boolean)))];
    }

    function compareStates(a, b) {
        for (let i = 0; i < a.totals.length; i++) {
            const difference = b.totals[i] - a.totals[i];
            if (difference) return difference;
        }
        return a.mud - b.mud || a.plan.attempts - b.plan.attempts;
    }

    function findRoutes(engine, bridge, data, equip, props, budget, priority = []) {
        const original = { equip, exts: equip.exts, steps: [], attempts: 0, cost: null };
        const routes = new Map([['', original]]);
        if (!props.length || budget <= 0) return [original];

        function verify(indices) {
            const key = indices.join(',');
            if (!routes.has(key)) routes.set(key, acceptedPlan(engine, bridge, data, equip, indices, budget));
            return routes.get(key);
        }

        // Include existing single-target strategies and every affordable point at which each can stop.
        for (const prop of props) {
            const proposal = engine.analyzeRefinement(bridge, equip, prop, budget, data, budget);
            const indices = [];
            for (const step of proposal.plan?.accepts || []) {
                indices.push(step.index);
                if (!verify(indices)) break;
            }
        }
        if (!priority.length) return [...routes.values()].filter(Boolean);

        const pending = [{ plan: original, totals: priority.map(() => 0), mud: 0 }];
        const queued = new Set(['']);
        for (let visited = 0; pending.length && visited < MAX_EXPANSIONS; visited++) {
            pending.sort((a, b) => (visited % 3 === 2 ? a.mud - b.mud : 0) || compareStates(a, b));
            const state = pending.shift().plan;
            const path = state.steps.map(step => step.index);
            for (const roll of openings(bridge, engine, state, props, budget)) {
                const indices = path.concat(state.attempts + roll.index);
                const branch = verify(indices);
                const key = indices.join(',');
                if (!branch || branch.cost.lianjin >= budget || queued.has(key)) continue;
                queued.add(key);
                const totals = priority.map(prop => branch.exts.reduce((sum, line) =>
                    sum + (line?.prop === prop ? Number(line.value) || 0 : 0), 0));
                pending.push({ plan: branch, totals, mud: branch.cost.lianjin });
            }
        }
        return [...routes.values()].filter(Boolean);
    }

    root.PersonalEquipmentRefinement = { findRoutes };
})(typeof window !== 'undefined' ? window : globalThis);
