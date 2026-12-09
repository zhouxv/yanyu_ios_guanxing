(function (root) {
    'use strict';

    function propName(prop) {
        return EQUIP_DATA.propNames[prop] || prop;
    }

    async function settingsRequest(op, config) {
        const response = await fetch('../api/equipment-planner/config', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ op, config }), cache: 'no-store',
        });
        if (!response.ok) throw new Error('无法读写本地方案。');
        return (await response.json()).config;
    }

    function mount(options) {
        const get = id => document.getElementById('personal' + id);
        const core = PersonalEquipmentPlanner;
        const model = core.catalog(EQUIP_DATA, EquipmentAutoOptimizer);
        const form = get('Form');
        const results = createPersonalEquipmentResults({ get, partNames: options.partNames });
        const groupButtons = Array.from(get('AddOptions').querySelectorAll('[data-add-group]'));
        let running = false;
        let stopped = false;
        let loading = true;
        let canPlan = false;
        let saveQueue = Promise.resolve();
        const editor = createPersonalEquipmentEditor({
            container: get('Rows'), rowTemplate: get('RowTemplate'), goalTemplate: get('GoalTemplate'),
            memberTemplate: get('MemberTemplate'),
            partNames: options.partNames, core, model, changed: updateButtons, globalMud: () => Number(get('Mud').value),
        });

        function readConfig() {
            return {
                version: core.CONFIG_VERSION, count: Number(get('Count').value), mud: Number(get('Mud').value),
                order: results.order(), rows: editor.read(),
            };
        }

        function saveConfig(config) {
            saveQueue = saveQueue.then(async () => {
                try {
                    await settingsRequest('save', config);
                    get('Saved').textContent = '方案已保存。';
                } catch (error) {
                    get('Saved').textContent = error.message || '无法保存方案。';
                }
                get('Saved').hidden = false;
            });
            return saveQueue;
        }

        function readSave() {
            const state = options.readState();
            canPlan = Boolean(state);
            return state;
        }

        function updateButtons() {
            get('Add').disabled = loading || running || !editor.canAdd();
            for (const button of groupButtons) {
                button.disabled = loading || running || !editor.canAdd(button.dataset.addGroup);
            }
            get('Run').disabled = loading || running || !canPlan;
            get('Save').disabled = loading || running;
            get('Stop').hidden = !running;
            get('Stop').disabled = stopped;
        }

        async function run(event) {
            event.preventDefault();
            if (running || loading) return;
            const config = readConfig();
            const jobs = core.expandRows(config.rows);
            const startState = readSave();
            if (!startState || !jobs.length) {
                get('Status').textContent = startState ? '请先添加一个装备组或部位。' : '请先在观星中导入或选中存档。';
                updateButtons();
                return;
            }
            running = true;
            stopped = false;
            results.begin(jobs.length);
            get('Status').textContent = '正在读取打造状态。';
            get('Progress').max = 1;
            get('Progress').value = 0;
            get('Progress').hidden = false;
            editor.setDisabled(true);
            get('Count').disabled = get('Mud').disabled = true;
            updateButtons();
            saveConfig(config);
            try {
                await options.ensureEquipmentEngine();
                const groups = await core.plan(model, options.bridge, startState, jobs, {
                    count: config.count,
                    mud: config.mud,
                    cancelled: () => stopped,
                    yieldControl: () => new Promise(resolve => root.setTimeout(resolve, 0)),
                    progress(done, total, route, row) {
                        get('Progress').max = total || 1;
                        get('Progress').value = done;
                        if (route) {
                            const label = options.partNames[row.part] + (row.target ? ' · ' + propName(row.target) : '');
                            get('Status').textContent = '正在推演 ' + label + ' · ' + route.location +
                                ' · ' + route.paperName + '（' + (done + 1) + ' / ' + total + '）';
                        }
                    },
                });
                results.show(groups, stopped);
                get('Status').textContent = stopped ? '已停止，可查看目前的结果。' : '规划完成。已按复验路线排名。';
            } catch (error) {
                get('Summary').textContent = '本次规划中止。';
                get('Status').textContent = '规划中止。' + error.message;
            } finally {
                running = false;
                get('Progress').hidden = true;
                editor.setDisabled(false);
                get('Count').disabled = get('Mud').disabled = false;
                updateButtons();
            }
        }

        get('Add').addEventListener('click', () => editor.add(null, true));
        for (const button of groupButtons) {
            button.addEventListener('click', () => editor.add(button.dataset.addGroup, true));
        }
        get('Save').addEventListener('click', () => { if (form.reportValidity()) saveConfig(readConfig()); });
        get('Stop').addEventListener('click', () => { stopped = true; updateButtons(); });
        form.addEventListener('submit', run);
        updateButtons();
        settingsRequest('load').then(config => {
            if (![1, 2, 3, core.CONFIG_VERSION].includes(config?.version)) return;
            get('Count').value = Math.max(1, Math.min(500, Number(config.count) || 20));
            get('Mud').value = Math.max(10, Math.min(1000, Number(config.mud) || 200));
            results.loadOrder(config.order);
            for (const row of core.loadRows(config, options.partNames)) editor.add(row);
        }).catch(error => {
            get('Saved').textContent = error.message || '无法读取本地方案。';
            get('Saved').hidden = false;
        }).finally(() => {
            loading = false;
            readSave();
            get('Status').textContent = canPlan ? '已读取当前存档。' : '请先在观星中导入或选中存档。';
            updateButtons();
        });
    }

    root.mountPersonalEquipmentPlanner = mount;
})(window);
