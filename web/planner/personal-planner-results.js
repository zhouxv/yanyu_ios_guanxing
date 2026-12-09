(function (root) {
    'use strict';

    const PAGE_SIZE = 20;
    const ORDERS = ['attribute', 'score', 'silver', 'mud'];
    const NUMBER = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
    const core = PersonalEquipmentPlanner;

    function html(value) {
        return String(value).replace(/[&<>"']/g, char => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
        ));
    }

    function propName(prop) {
        return EQUIP_DATA.propNames[core.propKey(prop)] || prop;
    }

    function formatStat(value, percent) {
        return NUMBER.format(value) + (percent ? '%' : '');
    }

    function formatSilver(copper) {
        return NUMBER.format(Math.floor(copper / 1000)) + ' 两 ' + (copper % 1000) + ' 文';
    }

    function propText(item) {
        const value = core.displayedValue(item.prop, item.value);
        return propName(item.prop) + ' ' + (value > 0 ? '+' : '') + formatStat(value, core.isPercent(item.prop));
    }

    function propsHtml(list) {
        return list.filter(Boolean).map(item => '<span>' + html(propText(item)) + '</span>').join('') || '无';
    }

    function costHtml(cost, materials = false) {
        const entries = materials ? cost.materials.map(item =>
            '<span>' + html(item.name) + ' × ' + NUMBER.format(item.amount) + '</span>') : [];
        return '<div class="personal-cost-values"><span>' + formatSilver(cost.silver) +
            '</span><span>连金泥 × ' + NUMBER.format(cost.mud) + '</span>' + entries.join('') + '</div>';
    }

    function ratingHtml({ rating }, details = true) {
        return '<div class="personal-score"><strong>' + NUMBER.format(rating.finalScore) + '</strong><span>' +
            html(rating.grade) + '</span></div>' + (details ? '<small class="personal-result-note">精炼 ' +
            NUMBER.format(rating.baseScore) + ' · 地区 +' + NUMBER.format(rating.bonus) + '</small>' : '');
    }

    function statsHtml(route) {
        if (!route.stat) return '<span class="personal-result-note">评分属性 ' + html(propName(route.rating.prop)) + '</span>';
        const { total, base, refine, region, percent } = route.stat;
        const secondary = route.secondary ? '<small class="personal-result-note">附目标 ' +
            html(propName(route.secondaryProp)) + ' ' + formatStat(route.secondary.total, route.secondary.percent) + '</small>' : '';
        return '<strong>' + html(propName(route.prop)) + ' ' + formatStat(total, percent) + '</strong>' +
            '<small class="personal-result-note">基础 ' + formatStat(base, percent) + ' · 词条 ' +
            formatStat(refine, percent) + ' · 地区 ' + formatStat(region, percent) + '</small>' + secondary;
    }

    function sourceText(route, includeCraftsman = false) {
        const craftsman = includeCraftsman ? EQUIP_DATA.craftsman[route.npcId]?.name : '';
        return [route.location, craftsman, route.paperName, '第 ' + route.craftIndex + ' 件'].filter(Boolean).join(' · ');
    }

    function resultRow(route, partNames, nameHtml, includeCraftsman = false) {
        const quality = route.color === 4 ? '紫装' : '蓝装';
        return '<tr class="personal-result-row"><th scope="row">' + nameHtml +
            '<small class="personal-result-note">' + html(partNames[route.part] + ' · ' + quality) + '</small>' +
            '<small class="personal-result-note">' + html(sourceText(route, includeCraftsman)) + '</small></th>' +
            '<td>' + statsHtml(route) + '</td><td><div class="personal-result-lines">' + propsHtml(route.exts) + '</div></td>' +
            '<td><div class="personal-result-lines">' + propsHtml(route.region) + '</div></td>' +
            '<td>' + ratingHtml(route) + '</td><td>' + costHtml(route.cost.total) + '</td></tr>';
    }

    function rowHtml(card, index, partNames) {
        const name = '<button type="button" class="personal-result-toggle" data-result="' + index +
            '" aria-expanded="false" aria-controls="personalRoute' + index + '">' + html(card.primary.name) + '</button>';
        return resultRow(card.primary, partNames, name) +
            '<tr id="personalRoute' + index + '" class="personal-route-details" hidden><td colspan="6"></td></tr>';
    }

    function routeDetails(route) {
        const { cost, craftIndex, attempts, upgradeFrom, level, steps } = route;
        const kept = steps.map(step => '<li>第 ' + step.index + ' 次保留槽位 ' + step.slot + ' · ' +
            html(propText(step)) + '</li>').join('');
        return '<div class="personal-route-total"><strong>总成本</strong>' + costHtml(cost.total, true) + '</div>' +
            '<div class="personal-stages"><div><b>打造 · ' + craftIndex + ' 件</b>' + costHtml(cost.craft, true) + '</div>' +
            '<div><b>升炼' + (upgradeFrom ? ' · ' + upgradeFrom + ' → ' + level + ' 级' : '') +
            '</b>' + costHtml(cost.upgrade, true) + '</div><div><b>精炼 · ' + attempts +
            ' 次</b>' + costHtml(cost.refinement, true) + '</div></div>' +
            (kept ? '<ol class="personal-keeps" aria-label="精炼保留步骤">' + kept + '</ol>' :
                '<p class="field-hint">直接保留初始词条。</p>');
    }

    function alternateHtml(route, includeCraftsman) {
        const target = route.prop ? propName(route.prop) + ' ' + formatStat(route.stat.total, route.stat.percent) : propName(route.rating.prop);
        return '<details class="personal-alternate"><summary>' + html(sourceText(route, includeCraftsman) + ' · ' + target) + ' · ' +
            html(route.rating.grade) + ' ' + NUMBER.format(route.rating.finalScore) + ' · ' + formatSilver(route.cost.total.silver) +
            ' · 连金泥 × ' + NUMBER.format(route.cost.total.mud) + '</summary><div class="personal-alternate-metrics">' +
            statsHtml(route) + ratingHtml(route) + '<div class="personal-result-lines">' + propsHtml(route.exts) +
            '</div></div>' + routeDetails(route) + '</details>';
    }

    function detailsHtml(card, includeCraftsman = false) {
        return routeDetails(card.primary) + (card.alternatives.length ?
            '<details class="personal-alternates"><summary>其他达标路线（' + card.alternatives.length + '）</summary>' +
            card.alternatives.map(route => alternateHtml(route, includeCraftsman)).join('') + '</details>' : '');
    }

    const EXPORT_STYLE = [
        ':root{color-scheme:light;--paper:#fff;--wash:#f2f5fa;--ink:#1a2838;--muted:#526174;--line:#d8e2ee;--accent:#086b60}',
        '*{box-sizing:border-box}body{margin:0;background:var(--wash);color:var(--ink);font:14px/1.55 system-ui,sans-serif}',
        'main{max-width:1400px;margin:auto;padding:clamp(16px,4vw,42px)}h1{font-size:1.65rem;line-height:1.25;margin:0}',
        'p{margin:.45rem 0}.summary,.field-hint,.personal-result-note{color:var(--muted)}',
        '.filters{display:flex;flex-wrap:wrap;gap:.45rem 1.25rem;margin:.85rem 0}.filters div{display:flex;gap:.45rem}.filters dt{font-weight:650}.filters dd{margin:0}',
        '.table{margin-top:1rem;overflow-x:auto;background:var(--paper);border:1px solid var(--line);border-radius:8px}',
        'table{border-collapse:collapse;width:100%;min-width:820px;font-variant-numeric:tabular-nums}',
        'th,td{text-align:left;vertical-align:top;padding:.65rem .8rem;border-bottom:1px solid var(--line)}thead{background:var(--wash)}th[scope=row]{font-weight:400}',
        '.personal-result-note{display:block;font-size:.84em}.personal-result-lines,.personal-cost-values{display:flex;flex-wrap:wrap;gap:.15rem .65rem}',
        '.personal-result-lines span{white-space:nowrap}.personal-score{display:flex;align-items:baseline;gap:.35rem}.personal-score span{font-size:.85em;color:var(--accent);font-weight:600}',
        '.personal-route-details td{background:#fbfcfe;padding-top:.4rem;padding-bottom:.5rem}summary{width:fit-content;color:var(--accent);font-weight:600;cursor:pointer}',
        '.personal-route-total,.personal-alternates{margin-top:.5rem}.personal-stages{display:grid;grid-template-columns:repeat(3,1fr);gap:.6rem;margin:.5rem 0}',
        '.personal-stages>div{background:var(--wash);padding:.45rem .65rem;border-radius:5px}.personal-keeps{margin:.5rem 0;padding-left:1.5rem}',
        '.personal-alternate{border-top:1px solid var(--line);margin:.45rem 0;padding-top:.4rem}.personal-alternate-metrics{margin:.45rem 0}',
        '@media print{body{background:white}main{padding:0}.table{overflow:visible}table{min-width:0}tr{break-inside:avoid}}',
    ].join('');

    function exportDocument(cards, partNames, filters, stopped, now) {
        const filterHtml = filters.map(([label, value]) => '<div><dt>' + html(label) + '</dt><dd>' + html(value) + '</dd></div>').join('');
        const rows = cards.map(card => resultRow(card.primary, partNames, '<strong>' + html(card.primary.name) + '</strong>', true) +
            '<tr class="personal-route-details"><td colspan="6"><details><summary>查看打造、升炼和精炼步骤</summary>' +
            detailsHtml(card, true) + '</details></td></tr>').join('');
        const exportedAt = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' }).format(now);
        return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
            '<title>装备打造路线</title><style>' + EXPORT_STYLE + '</style></head><body><main><h1>装备打造路线</h1>' +
            '<p class="summary">共 ' + NUMBER.format(cards.length) + ' 件 · ' + html(exportedAt) +
            (stopped ? ' · 已计算范围' : '') + '</p><dl class="filters" aria-label="导出时的筛选与排序">' + filterHtml + '</dl>' +
            '<p>每条路线均从本次规划使用的存档起算。第 N 件表示在对应地点用该图纸连续打造 N 次。</p>' +
            '<div class="table" role="region" aria-label="已导出的装备路线" tabindex="0"><table><thead><tr>' +
            '<th scope="col">装备与路线</th><th scope="col">成品属性</th><th scope="col">最终词条</th><th scope="col">地区附加</th>' +
            '<th scope="col">评分</th><th scope="col">总成本</th></tr></thead><tbody>' + rows + '</tbody></table></div></main></body></html>';
    }

    function saveReport(cards, partNames, filters, stopped) {
        const now = new Date();
        const timestamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
            .map(field => String(field).padStart(2, '0'));
        const report = exportDocument(cards, partNames, filters, stopped, now);
        const url = URL.createObjectURL(new Blob([report], { type: 'text/html;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = '装备打造路线_' + timestamp.slice(0, 3).join('') + '_' + timestamp.slice(3).join('') + '.html';
        document.body.append(link);
        try {
            link.click();
        } finally {
            link.remove();
            root.setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
    }

    function replaceOptions(select, fallback, entries) {
        const previous = select.value;
        select.replaceChildren(new Option(fallback[1], fallback[0]), ...entries.map(([key, label]) => new Option(label, key)));
        select.value = [...select.options].some(option => option.value === previous) ? previous : fallback[0];
    }

    function propertyOptions(routes, key) {
        const props = new Set();
        for (const route of routes) {
            for (const item of route[key]) {
                if (item?.value > 0) props.add(core.propKey(item.prop));
            }
        }
        return [...props].map(prop => [prop, propName(prop)]).sort((a, b) => a[1].localeCompare(b[1], 'zh'));
    }

    function createResults({ get, partNames }) {
        const part = get('ResultPart');
        const goal = get('ResultGoal');
        const affix = get('ResultAffix');
        const region = get('ResultRegion');
        const grade = get('ResultGrade');
        const sort = get('Sort');
        const sortAttribute = sort.querySelector('option[value="attribute"]');
        const reset = get('ResetFilters');
        const exportButton = get('ExportResults');
        const table = get('ResultTable');
        const body = get('ResultBody');
        const blank = get('ResultEmpty');
        const more = get('ResultMore');
        const filterFields = [['部位', part], ['主目标', goal], ['最终词条', affix],
            ['地区附加', region], ['档次', grade], ['排序', sort]];
        const controls = filterFields.map(([, control]) => control).concat(reset);
        let jobs = [];
        let routes = [];
        let cards = [];
        let pageSize = 0;
        let preference = 'attribute';
        let stopped = false;

        function clearFilters() {
            part.value = '0';
            goal.value = 'all';
            affix.value = '';
            region.value = '';
            grade.value = 'premium';
        }

        function syncFilters() {
            const parts = new Set(jobs.map(job => job.part));
            replaceOptions(part, ['0', '全部部位'], Object.entries(partNames).filter(([id]) => parts.has(Number(id))));
            const partId = Number(part.value);
            const scopedJobs = jobs.filter(job => !partId || job.part === partId);
            const targets = [...new Set(scopedJobs.map(job => job.target))];
            replaceOptions(goal, ['all', '全部主目标'], targets.map(prop => [prop, prop ? propName(prop) : '不限主目标']));
            const target = goal.value === 'all' ? null : goal.value;
            const scopedRoutes = routes.filter(route => (!partId || route.part === partId) && (target === null || route.prop === target));
            replaceOptions(affix, ['', '不限词条'], propertyOptions(scopedRoutes, 'exts'));
            replaceOptions(region, ['', '不限附加'], propertyOptions(scopedRoutes, 'region'));
            const singleTarget = Boolean(target || (target === null && targets.length === 1 && targets[0]));
            sortAttribute.disabled = !singleTarget;
            sort.value = preference === 'attribute' && !singleTarget ? 'score' : preference;
            return { part: partId, target, affix: affix.value, region: region.value, grade: grade.value, singleTarget };
        }

        function showMore() {
            const end = Math.min(pageSize + PAGE_SIZE, cards.length);
            body.insertAdjacentHTML('beforeend', cards.slice(pageSize, end)
                .map((card, index) => rowHtml(card, pageSize + index, partNames)).join(''));
            pageSize = end;
            more.hidden = pageSize >= cards.length;
            more.textContent = '显示更多（' + NUMBER.format(pageSize) + ' / ' + NUMBER.format(cards.length) + '）';
        }

        function render() {
            const filters = syncFilters();
            cards = core.resultCards(routes, filters, sort.value, filters.singleTarget);
            pageSize = 0;
            body.replaceChildren();
            table.hidden = exportButton.disabled = !cards.length;
            blank.hidden = Boolean(cards.length);
            blank.textContent = '当前筛选下没有达到所选档次的装备。';
            get('Summary').textContent = '符合 ' + NUMBER.format(cards.length) + ' 件' + (stopped ? ' · 已计算范围' : '');
            showMore();
        }

        for (const control of [part, goal, affix, region, grade]) control.addEventListener('change', render);
        sort.addEventListener('change', () => {
            preference = sort.value;
            render();
        });
        reset.addEventListener('click', () => { clearFilters(); render(); });
        more.addEventListener('click', showMore);
        exportButton.addEventListener('click', () => {
            if (cards.length) {
                const filters = filterFields.map(([label, control]) => [label, control.selectedOptions[0].textContent]);
                saveReport(cards, partNames, filters, stopped);
            }
        });
        body.addEventListener('click', event => {
            const toggle = event.target.closest('[data-result]');
            if (!toggle) return;
            const details = document.getElementById(toggle.getAttribute('aria-controls'));
            const open = details.hidden;
            if (open && !details.cells[0].hasChildNodes()) details.cells[0].innerHTML = detailsHtml(cards[Number(toggle.dataset.result)]);
            details.hidden = !open;
            toggle.setAttribute('aria-expanded', String(open));
        });

        return {
            loadOrder(order) { preference = ORDERS.includes(order) ? order : 'attribute'; },
            order: () => preference,
            begin(count) {
                jobs = [];
                routes = [];
                cards = [];
                body.replaceChildren();
                blank.hidden = table.hidden = more.hidden = exportButton.disabled = true;
                controls.forEach(control => { control.disabled = true; });
                get('Summary').textContent = '正在计算 ' + count + ' 个打造目标。';
            },
            show(groups, wasStopped) {
                jobs = groups.map(group => group.row);
                routes = groups.flatMap(group => group.results);
                stopped = wasStopped;
                clearFilters();
                controls.forEach(control => { control.disabled = false; });
                render();
            },
        };
    }

    root.createPersonalEquipmentResults = createResults;
})(window);
