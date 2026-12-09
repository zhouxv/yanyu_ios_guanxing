(function (root) {
    'use strict';

    const INHERIT = 'shared';
    const NUMBER_FIELDS = ['paper', 'place', 'mud', 'minimum'];

    function field(container, key) {
        return container.querySelector('[data-key="' + key + '"]');
    }

    function optionsFor(select, options, value, missingLabel) {
        const entries = [...options];
        const selected = String(value ?? '');
        if (!entries.some(([key]) => String(key) === selected) && missingLabel) {
            entries.push([selected, missingLabel]);
        }
        select.replaceChildren(...entries.map(([key, label]) => new Option(label, key)));
        select.value = entries.some(([key]) => String(key) === selected) ? selected : String(entries[0][0]);
    }

    function labelOf(choices, value) {
        return choices.find(([key]) => key === value)?.[1];
    }

    function blankRow() {
        return { part: 0, secondary: '', region: '', paper: 0, place: 0, mud: null, goals: [] };
    }

    function valueOf(key, value) {
        return NUMBER_FIELDS.includes(key) ? Number(value) || (key === 'paper' || key === 'place' ? 0 : null) : value;
    }

    function fillBudget(container, modeKey, settings) {
        const mode = Object.hasOwn(settings, 'mud') ? (settings.mud === null ? 'global' : 'custom') : INHERIT;
        field(container, modeKey).value = mode;
        const mud = field(container, 'mud');
        mud.value = settings.mud ?? '';
        mud.disabled = mode !== 'custom';
        mud.closest('label').hidden = mud.disabled;
    }

    function createEditor({ container, rowTemplate, goalTemplate, memberTemplate, partNames, core, model, changed, globalMud }) {
        const parts = Object.entries(partNames);
        const rowData = new WeakMap();
        const goalData = new WeakMap();
        const catalog = new Map([
            ...parts.map(([id]) => [Number(id), core.choices(model, { part: Number(id) })]),
            ...Object.keys(core.PART_GROUPS).map(group => [group, core.choices(model, { group })]),
            [0, core.choices(model, { part: 0 })],
        ]);
        const rows = () => Array.from(container.children);
        const selection = () => rows().map(row => rowData.get(row).entry);
        const partIds = entry => entry.group ? core.PART_GROUPS[entry.group].parts : entry.part ? [entry.part] : [];
        const usedParts = () => new Set(selection().flatMap(partIds));
        const activeScope = view => view.entry.group || view.part || view.entry.part;
        const broad = view => catalog.get(activeScope(view));
        const current = view => view.owner ? core.memberRow(view.owner.entry, view.part) : view.entry;
        const titleOf = prop => model.data.propNames[prop] || prop;
        const placeChoices = (view, paper) =>
            core.choices(model, { group: view.entry.group, part: view.part || view.entry.part, paper }).places;

        function updateParts() {
            const used = usedParts();
            for (const row of rows()) {
                const { entry } = rowData.get(row);
                if (entry.group) continue;
                const available = parts.filter(([id]) => Number(id) === entry.part || !used.has(Number(id)));
                if (!available.length && !entry.part) row.remove();
                else optionsFor(field(row, 'part'), [['', '选择部位'], ...available], entry.part || '');
            }
            changed();
        }

        function fillShared(view) {
            const { row, entry, owner } = view;
            const choices = broad(view);
            const resolved = current(view);
            const pick = (key, list, missing, catalogKey) => {
                const defaults = key === 'paper' || key === 'place' ? 0 : '';
                const options = [[defaults, '不限'], ...list];
                if (owner && key !== 'paper') {
                    const inherited = owner.entry[key];
                    const text = labelOf(broad(owner)[catalogKey], inherited) || inherited || '不限';
                    options.unshift([INHERIT, '沿用组 · ' + text]);
                }
                optionsFor(field(row, key), options, owner && key !== 'paper' && !Object.hasOwn(entry, key) ?
                    INHERIT : resolved[key], missing);
            };
            pick('secondary', choices.targets, resolved.secondary && titleOf(resolved.secondary) + '（当前不可选）', 'targets');
            pick('region', choices.regions, resolved.region && titleOf(resolved.region) + '（当前不可选）', 'regions');
            pick('paper', choices.papers, resolved.paper && '图纸 ' + resolved.paper + '（当前不可选）');
            const previousPlace = labelOf(choices.places, resolved.place);
            pick('place', placeChoices(view, resolved.paper),
                resolved.place && (previousPlace || '地点 ' + resolved.place) + '（当前图纸不可打造）', 'places');
            const enabled = Boolean(activeScope(view));
            for (const key of ['secondary', 'region', 'place', 'mud']) field(row, key).disabled = !enabled;
            field(row, 'paper').disabled = !enabled || Boolean(entry.group);
            row.querySelector('[data-action="picker"]').disabled = !enabled;
            if (owner) {
                field(row, 'mud').required = true;
                fillBudget(row, 'memberMudMode', entry);
            } else {
                field(row, 'mud').value = entry.mud ?? '';
            }
        }

        function fillGoal(element, view, goal) {
            const entry = current(view);
            const choices = broad(view);
            const effective = core.effectiveGoal(entry, goal);
            const sharedSecondary = entry.secondary && entry.secondary === goal.target ? '' : entry.secondary;
            const override = (key, list, shared, missing, source = list) => {
                const value = Object.hasOwn(goal, key) ? goal[key] : INHERIT;
                const defaultValue = key === 'paper' || key === 'place' ? 0 : '';
                const inherited = labelOf(source, shared) || (shared ? String(shared) : '不限');
                optionsFor(field(element, key), [[INHERIT, '共用 · ' + inherited], [defaultValue, '不限'], ...list],
                    value, missing);
            };
            override('secondary', choices.targets.filter(([prop]) => prop !== goal.target), sharedSecondary,
                goal.secondary && titleOf(goal.secondary));
            override('region', choices.regions, entry.region, goal.region && titleOf(goal.region));
            override('paper', choices.papers, entry.paper, goal.paper && '图纸 ' + goal.paper);
            const paper = field(element, 'paper');
            paper.disabled = Boolean(entry.group);
            paper.closest('label').hidden = paper.disabled;
            const previousPlace = labelOf(choices.places, effective.place);
            override('place', placeChoices(view, effective.paper), entry.place,
                previousPlace && previousPlace + '（当前图纸不可打造）', choices.places);

            const minimum = field(element, 'minimum');
            minimum.value = goal.minimum ?? '';
            minimum.placeholder = core.isPercent(goal.target) ? '不限（%）' : '不限';
            minimum.disabled = !goal.target;
            field(element, 'secondary').disabled = !goal.target;
            fillBudget(element, 'mudMode', goal);
        }

        function renderGoals(view) {
            const { row, entry } = view;
            const goals = entry.goals || [];
            const list = row.querySelector('[data-goals]');
            const previous = new Map(Array.from(list.children, element =>
                [goalData.get(element), [element.open, element.querySelector('.personal-goal-advanced').open]]));
            const counters = new Map();
            const groups = new Map();
            for (const goal of goals) groups.set(goal.target, (groups.get(goal.target) || 0) + 1);
            list.replaceChildren(...goals.map(goal => {
                const element = goalTemplate.content.firstElementChild.cloneNode(true);
                goalData.set(element, goal);
                const count = (counters.get(goal.target) || 0) + 1;
                counters.set(goal.target, count);
                const duplicate = groups.get(goal.target) > 1;
                const title = goal.target ? titleOf(goal.target) : '不限';
                element.querySelector('[data-goal-title]').textContent = title + (duplicate ? ' · 方案 ' + count : '');
                element.querySelector('[data-action="remove-variant"]').hidden = !duplicate && Boolean(goal.target);
                const [open, advanced] = previous.get(goal) || [];
                element.open = Boolean(open);
                element.querySelector('.personal-goal-advanced').open = advanced ?? ['paper', 'place', 'mud']
                    .some(key => Object.hasOwn(goal, key));
                if (entry.group) element.querySelector('.personal-goal-advanced > summary').textContent = '单独设置地点与预算';
                fillGoal(element, view, goal);
                return element;
            }));
            list.closest('details').hidden = !goals.length;
        }

        function showSelection(view) {
            const { row, entry, owner } = view;
            const picker = row.querySelector('[data-picker]');
            const selected = new Set(current(view).goals.map(goal => goal.target));
            const names = [...selected].map(prop => prop ? titleOf(prop) : '不限').join('、') || '不限';
            const inherited = owner && !Object.hasOwn(entry, 'goals');
            row.querySelector('[data-target-label]').textContent = inherited ? '沿用组 · ' + names : names;
            row.querySelector('[data-action="picker"]').setAttribute('aria-label', '多选主目标，当前 ' + names);
            for (const option of picker.querySelectorAll('[data-target]')) option.checked = selected.has(option.dataset.target);
            picker.querySelector('[data-action="clear-targets"]').setAttribute('aria-pressed', String(![...selected].some(Boolean)));
            picker.querySelector('[data-action="member-goals"]').textContent = inherited ? '单独设置主目标' : '沿用组内主目标';
            renderGoals(view);
        }

        function filterTargets(view, query) {
            const picker = view.row.querySelector('[data-picker]');
            let anyVisible = false;
            for (const choice of picker.querySelectorAll('.personal-target-choice')) {
                choice.hidden = !choice.textContent.toLowerCase().includes(query);
                anyVisible ||= !choice.hidden;
            }
            picker.querySelector('[data-no-targets]').hidden = anyVisible;
        }

        function setOptionsForScope(view) {
            const { row } = view;
            const targets = new Map(broad(view).targets);
            for (const { target } of current(view).goals) {
                if (target && !targets.has(target)) targets.set(target, titleOf(target) + '（当前不可选）');
            }
            row.querySelector('[data-target-options]').replaceChildren(...Array.from(targets, ([prop, name]) => {
                const label = document.createElement('label');
                label.className = 'personal-target-choice';
                const check = document.createElement('input');
                check.type = 'checkbox';
                check.dataset.target = prop;
                const text = document.createElement('span');
                text.textContent = name;
                label.append(check, text);
                return label;
            }));
            filterTargets(view, field(row, 'search').value.trim().toLowerCase());
            fillShared(view);
            showSelection(view);
        }

        function updateMember(view) {
            const { details, entry, owner, row } = view;
            const custom = Object.keys(entry).length > 0;
            details.querySelector('[data-member-status]').textContent = custom ? '有单独设置' : '沿用组设置';
            row.querySelector('[data-action="restore-member"]').hidden = !custom;
            const count = Object.values(owner.entry.overrides).filter(override => Object.keys(override).length).length;
            owner.row.querySelector('[data-group-status]').textContent = count ? count + ' 个部位有单独设置' : '';
        }

        function updateDependants(view) {
            if (view.owner) updateMember(view);
            for (const member of view.members || []) setOptionsForScope(member);
        }

        function setSetting(settings, key, value, sharedMud) {
            if (key === 'mudMode' || key === 'memberMudMode') {
                if (value === INHERIT) delete settings.mud;
                else settings.mud = value === 'global' ? null : sharedMud ?? globalMud();
            } else if (value === INHERIT) {
                delete settings[key];
            } else {
                settings[key] = valueOf(key, value);
            }
        }

        function editGoals(view) {
            if (!Object.hasOwn(view.entry, 'goals')) {
                view.entry.goals = current(view).goals.map(goal => ({ ...goal }));
            }
            return view.entry.goals;
        }

        function createRow(entry, owner, part, details) {
            const row = rowTemplate.content.firstElementChild.cloneNode(true);
            const view = { row, entry, owner, part, details };
            rowData.set(row, view);
            field(row, 'part').closest('label').hidden = Boolean(entry.group || owner);
            row.querySelector('[data-action="remove-part"]').hidden = Boolean(owner);
            field(row, 'memberMudMode').closest('label').hidden = !owner;
            row.querySelector('[data-action="member-goals"]').hidden = !owner;
            if (owner) {
                row.classList.add('personal-member-row');
                row.setAttribute('aria-label', partNames[part] + ' 单独设置');
                row.querySelector('[data-action="restore-member"]').setAttribute('aria-label', partNames[part] + ' 恢复共用');
            } else if (entry.group) {
                const group = core.PART_GROUPS[entry.group];
                row.dataset.group = entry.group;
                row.setAttribute('aria-label', group.name + ' 共用设置');
                row.querySelector('[data-group-title]').hidden = false;
                row.querySelector('[data-group-name]').textContent = group.name;
                row.querySelector('[data-group-parts]').textContent = group.parts.map(id => partNames[id]).join('、');
                field(row, 'paper').closest('label').hidden = true;
                row.querySelector('.personal-restrictions > summary').textContent = '共用地点与预算';
            }
            setOptionsForScope(view);
            row.querySelector('.personal-restrictions').open = Boolean(entry.paper || entry.place || entry.mud);
            return view;
        }

        function createMembers(view) {
            const panel = view.row.querySelector('[data-group-members]');
            panel.hidden = false;
            const list = panel.querySelector('[data-member-list]');
            view.members = core.PART_GROUPS[view.entry.group].parts.map(part => {
                const details = memberTemplate.content.firstElementChild.cloneNode(true);
                details.dataset.member = part;
                details.querySelector('[data-member-name]').textContent = partNames[part];
                const override = view.entry.overrides[part] ??= {};
                const member = createRow(override, view, part, details);
                details.append(member.row);
                list.append(details);
                updateMember(member);
                return member;
            });
        }

        function add(saved, focus = false) {
            const entry = typeof saved === 'string' ? { ...blankRow(), group: saved, overrides: {} } : saved || blankRow();
            if (entry.group) {
                const members = partIds(entry);
                for (const row of rows()) {
                    const existing = rowData.get(row).entry;
                    if (!members.includes(existing.part)) continue;
                    entry.overrides[existing.part] ??= core.partOverride(existing);
                    row.remove();
                }
            }
            const view = createRow(entry);
            container.append(view.row);
            if (entry.group) createMembers(view);
            updateParts();
            if (focus) {
                const control = entry.group ? view.row.querySelector('[data-action="picker"]') : field(view.row, 'part');
                control.focus();
            }
        }

        container.addEventListener('change', event => {
            const control = event.target;
            const view = rowData.get(control.closest('.personal-row'));
            if (!view) return;
            const { entry } = view;
            if (control.matches('[data-target]')) {
                const target = control.dataset.target;
                const goals = editGoals(view);
                if (control.checked) {
                    if (goals.length === 1 && !goals[0].target) goals.length = 0;
                    goals.push({ target, minimum: null });
                } else {
                    entry.goals = goals.filter(goal => goal.target !== target);
                }
                showSelection(view);
                updateDependants(view);
                return;
            }
            const key = control.dataset.key;
            if (!key || key === 'search' || (key === 'mud' && !control.checkValidity())) return;
            const item = control.closest('.personal-goal');
            if (item) {
                const goal = goalData.get(item);
                setSetting(goal, key, control.value, current(view).mud);
                fillGoal(item, view, goal);
            } else if (key === 'part') {
                Object.assign(entry, { ...blankRow(), part: Number(control.value), mud: entry.mud });
                field(view.row, 'search').value = '';
                setOptionsForScope(view);
                updateParts();
            } else {
                if (view.owner && key === 'paper' && !Number(control.value)) delete entry.paper;
                else setSetting(entry, key, control.value, view.owner?.entry.mud);
                fillShared(view);
                renderGoals(view);
            }
            updateDependants(view);
        });

        container.addEventListener('input', event => {
            const control = event.target;
            const view = rowData.get(control.closest('.personal-row'));
            if (!view) return;
            if (control.dataset.key === 'search') {
                filterTargets(view, control.value.trim().toLowerCase());
            } else if (control.type === 'number' && control.validity.valid) {
                const item = control.closest('.personal-goal');
                const settings = item ? goalData.get(item) : view.entry;
                settings[control.dataset.key] = valueOf(control.dataset.key, control.value);
            }
        });

        container.addEventListener('keydown', event => {
            if (event.key === 'Enter' && event.target.dataset.key === 'search') event.preventDefault();
        });

        container.addEventListener('click', event => {
            const button = event.target.closest('[data-action]');
            if (!button) return;
            const view = rowData.get(button.closest('.personal-row'));
            if (!view) return;
            const { row, entry } = view;
            switch (button.dataset.action) {
            case 'remove-part':
                row.remove();
                updateParts();
                break;
            case 'restore-member':
                for (const key of Object.keys(entry)) delete entry[key];
                setOptionsForScope(view);
                updateMember(view);
                view.details.querySelector('summary').focus();
                break;
            case 'picker': {
                const panel = row.querySelector('[data-picker]');
                panel.hidden = !panel.hidden;
                button.setAttribute('aria-expanded', String(!panel.hidden));
                if (!panel.hidden) field(row, 'search').focus();
                break;
            }
            case 'member-goals':
                if (Object.hasOwn(entry, 'goals')) delete entry.goals;
                else editGoals(view);
                setOptionsForScope(view);
                updateMember(view);
                break;
            case 'clear-targets':
                entry.goals = [];
                showSelection(view);
                updateDependants(view);
                break;
            case 'remove-variant':
                entry.goals = entry.goals.filter(goal => goal !== goalData.get(button.closest('.personal-goal')));
                showSelection(view);
                updateDependants(view);
                break;
            }
        });

        return {
            add,
            canAdd: group => group ? !selection().some(entry => entry.group === group) :
                usedParts().size < parts.length && selection().every(entry => entry.part || entry.group),
            read: () => selection().filter(entry => entry.part || entry.group).map(entry => {
                const result = structuredClone(entry);
                if (result.group) {
                    delete result.part;
                    result.overrides = Object.fromEntries(Object.entries(result.overrides)
                        .filter(([, override]) => Object.keys(override).length));
                }
                return result;
            }),
            setDisabled: disabled => rows().forEach(row => { row.disabled = disabled; }),
        };
    }

    root.createPersonalEquipmentEditor = createEditor;
})(window);
