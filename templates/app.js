document.addEventListener('DOMContentLoaded', () => {
    // Initialize Map
    const map = L.map('map').setView([28.0, 85.0], 6); // Centered roughly on Nepal/Himalayas
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap'
    }).addTo(map);

    let markers = [];
    let displayedEventIds = new Set();
    const feedContainer = document.getElementById('live-feed');
    const detailContainer = document.getElementById('incident-detail');
    const globalStatus = document.getElementById('global-status');
    const modelStatus = document.getElementById('model-status');
    const feedSummary = document.getElementById('feed-summary');
    const filterButtons = document.querySelectorAll('.feed-filter-btn');
    let activeFeedFilter = 'all';

    // Poll Backend API
    setInterval(fetchLiveFeed, 5000);
    fetchLiveFeed(); // Initial fetch
    fetchSystemStatus();
    setInterval(fetchSystemStatus, 30000);

    async function fetchLiveFeed() {
        try {
            const response = await fetch('/api/live_feed');
            const events = await response.json();
            
            if (events.length > 0 && feedContainer.innerHTML.includes('Waiting')) {
                feedContainer.innerHTML = '';
            }

            events.forEach(event => {
                const eventId = event.timestamp.toString();
                if (!displayedEventIds.has(eventId)) {
                    displayedEventIds.add(eventId);
                    renderEventCard(event, eventId);
                    plotOnMap(event, eventId);
                }
            });
            
            updateGlobalStatus(events[0]);
            
        } catch (error) {
            console.error("Error fetching live feed:", error);
        }
    }

    function renderEventCard(event, eventId) {
        const status = event.fusion_result.status.toLowerCase();
        const card = document.createElement('div');
        card.className = `event-card fade-in`;
        card.dataset.status = status;
        card.innerHTML = `
            <div class="event-header">
                <span class="badge ${status}">${event.fusion_result.status}</span>
                <span style="color:var(--text-secondary); font-size: 0.8rem;">
                    ${new Date(event.timestamp * 1000).toLocaleTimeString()}
                </span>
            </div>
            <div class="event-text">
                "<i>${event.input.text_data}</i>"
            </div>
        `;
        
        card.addEventListener('click', () => showDetails(event));
        
        // Add to top of feed
        feedContainer.prepend(card);
        applyFeedFilter();
        updateFeedSummary();
        
        // Auto-select first event
        if (displayedEventIds.size === 1) {
            showDetails(event);
        }
    }

    function applyFeedFilter() {
        const cards = feedContainer.querySelectorAll('.event-card');
        cards.forEach((card) => {
            const status = card.dataset.status || 'normal';
            const shouldShow = activeFeedFilter === 'all' || status === activeFeedFilter;
            card.style.display = shouldShow ? '' : 'none';
        });
        updateFeedSummary();
    }

    function updateFeedSummary() {
        if (!feedSummary) return;
        const cards = Array.from(feedContainer.querySelectorAll('.event-card'));
        const visible = cards.filter((card) => card.style.display !== 'none');
        const total = cards.length;
        const alertCount = cards.filter((card) => card.dataset.status === 'alert').length;
        feedSummary.textContent = `${visible.length}/${total} events shown` + (alertCount ? ` · ${alertCount} alert${alertCount === 1 ? '' : 's'}` : '');
    }

    filterButtons.forEach((button) => {
        button.addEventListener('click', () => {
            filterButtons.forEach((btn) => btn.classList.remove('active'));
            button.classList.add('active');
            activeFeedFilter = button.dataset.status || 'all';
            applyFeedFilter();
        });
    });

    function showDetails(event) {
        const res = event.fusion_result;
        const b = res.breakdown;
        
        let html = `
            <div style="margin-bottom: 1rem;">
                <span class="badge ${res.status.toLowerCase()}" style="font-size:1rem;">${res.status} Alert</span>
                <span style="float:right; font-weight:bold; font-size: 1.2rem; color:var(--text-primary);">
                    P = ${(res.final_probability * 100).toFixed(1)}%
                </span>
            </div>
            
            <div class="detail-row">
                <span class="detail-label">CNN Vision (Weight: 40%)</span>
                <span class="detail-value">${b.cnn_class} (${(b.cnn_score*100).toFixed(1)}%)</span>
            </div>
            <div class="detail-row">
                <span class="detail-label">LSTM Sequence (Weight: 35%)</span>
                <span class="detail-value">Risk: ${(b.lstm_score*100).toFixed(1)}%</span>
            </div>
            <div class="detail-row">
                <span class="detail-label">NLP Text (Weight: 15%)</span>
                <span class="detail-value">${b.nlp_urgency} (${(b.nlp_prob*100).toFixed(1)}%)</span>
            </div>
            <div class="detail-row">
                <span class="detail-label">Cluster Map (Weight: 10%)</span>
                <span class="detail-value">Zone ${b.zone_id} (${(b.cluster_danger*100).toFixed(1)}%)</span>
            </div>
            <div class="detail-row">
                <span class="detail-label">Location (Lat/Lon)</span>
                <span class="detail-value">${res.location.lat.toFixed(2)}, ${res.location.lon.toFixed(2)}</span>
            </div>
        `;
        
        if (res.damage_preview) {
            html += `
                <div style="margin-top: 1.5rem;">
                    <h3 style="font-size: 0.9rem; color: var(--text-secondary); margin-bottom: 0.5rem;">CycleGAN Damage Preview</h3>
                    <img src="${res.damage_preview}" class="damage-preview" alt="Synthetic Damage Preview">
                </div>
            `;
        }
        
        detailContainer.innerHTML = html;
        
        // Pan map
        map.flyTo([res.location.lat, res.location.lon], 9, {
            animate: true,
            duration: 1.5
        });
    }

    function plotOnMap(event, eventId) {
        const res = event.fusion_result;
        let color = '#10b981'; // normal
        if (res.status === 'Watch') color = '#3b82f6';
        if (res.status === 'Warning') color = '#f59e0b';
        if (res.status === 'Alert') color = '#ef4444';
        
        const circle = L.circleMarker([res.location.lat, res.location.lon], {
            radius: 8,
            fillColor: color,
            color: '#1e293b',
            weight: 2,
            opacity: 1,
            fillOpacity: 0.8
        }).addTo(map);
        
        circle.bindPopup(`<b>${res.status}</b><br>P=${res.final_probability}`);
        markers.push(circle);
    }
    
    function updateGlobalStatus(latestEvent) {
        if (!latestEvent) return;
        const status = latestEvent.fusion_result.status;
        globalStatus.className = `status-pill ${status.toLowerCase()}`;
        globalStatus.textContent = `System Status: ${status}`;
    }

    async function fetchSystemStatus() {
        if (!modelStatus) return;
        try {
            const response = await fetch('/api/system_status');
            const status = await response.json();
            const modes = status.runtime_modes || {};
            const loaded = Object.values(modes).filter((m) => m === 'loaded').length;
            const total = Object.keys(modes).length;
            modelStatus.textContent = `Models: ${loaded}/${total} live`;
            modelStatus.title = JSON.stringify(status, null, 2);
        } catch (error) {
            modelStatus.textContent = 'Models: offline';
            console.error('Error fetching system status:', error);
        }
    }

    // Retrain Admin Functionality
    const btnRetrain = document.getElementById('btn-retrain');
    const retrainStatus = document.getElementById('retrain-status');

    // --- Model Playground ---
    const resultBox = document.getElementById('playground-result');
    const tabs = document.querySelectorAll('.pg-tab');
    const panels = document.querySelectorAll('.pg-panel');

    tabs.forEach((tab) => {
        tab.addEventListener('click', () => {
            tabs.forEach((t) => t.classList.remove('active'));
            panels.forEach((p) => p.classList.remove('active'));
            tab.classList.add('active');
            document.getElementById(`pgpanel-${tab.dataset.pgtab}`).classList.add('active');
        });
    });

    const chartTheme = {
        color: '#64748b',
        grid: 'rgba(148, 163, 184, 0.35)',
        font: "'Inter', sans-serif",
    };

    function applyChartTheme(config) {
        const merged = JSON.parse(JSON.stringify(config));
        const scaleDefaults = {
            ticks: { color: chartTheme.color, font: { family: chartTheme.font, size: 11 } },
            grid: { color: chartTheme.grid },
            border: { color: chartTheme.grid },
        };
        if (merged.options) {
            merged.options.plugins = merged.options.plugins || {};
            merged.options.plugins.legend = merged.options.plugins.legend || {};
            if (merged.options.plugins.legend.labels === undefined) {
                merged.options.plugins.legend.labels = { color: chartTheme.color, font: { family: chartTheme.font } };
            }
            merged.options.scales = merged.options.scales || {};
            ['x', 'y', 'r'].forEach((axis) => {
                if (merged.options.scales[axis]) {
                    merged.options.scales[axis] = {
                        ...scaleDefaults,
                        ...merged.options.scales[axis],
                        ticks: { ...scaleDefaults.ticks, ...(merged.options.scales[axis].ticks || {}) },
                        grid: { ...scaleDefaults.grid, ...(merged.options.scales[axis].grid || {}) },
                    };
                }
            });
        }
        if (merged.type === 'radar' && merged.data?.datasets) {
            merged.data.datasets.forEach((ds) => {
                if (ds.pointBackgroundColor === '#fff') {
                    ds.pointBackgroundColor = '#4f46e5';
                }
            });
        }
        return merged;
    }

    function createChart(canvasId, config) {
        const ctx = document.getElementById(canvasId);
        if (!ctx) return null;
        if (ctx.chartInstance) {
            ctx.chartInstance.destroy();
        }
        const chart = new Chart(ctx, applyChartTheme(config));
        ctx.chartInstance = chart;
        return chart;
    }

    function renderModelTable(tableId, rows) {
        const tbody = document.querySelector(`#${tableId} tbody`);
        if (!tbody) return;
        tbody.innerHTML = rows.map((item) => {
            const status = item.selected ? 'Best' : 'Other';
            return `
                <tr>
                    <td>${item.name}</td>
                    <td>${item.type}</td>
                    <td>${item.accuracy !== null && item.accuracy !== undefined ? `${(item.accuracy * 100).toFixed(1)}%` : 'n/a'}</td>
                    <td>${item.params}</td>
                    <td>${item.strengths}</td>
                    <td><span class="table-badge ${item.selected ? 'best' : 'other'}">${status}</span></td>
                </tr>
            `;
        }).join('');
    }

    function renderAnalytics(data) {
        if (!data) return;

        const setText = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
        };

        setText('stat-total', data.log_stats.total_events);
        setText('stat-alerts', data.log_stats.alerts);
        setText('stat-warnings', data.log_stats.warnings);
        setText('stat-models', Object.values(data.runtime).filter((m) => m === 'loaded').length);

        setText('class-best-model', data.classification.best_model);
        setText('class-best-acc', `${(data.classification.best_accuracy * 100).toFixed(1)}% accuracy`);
        setText('class-dataset-name', data.classification.dataset);
        setText('class-dataset-size', `${data.classification.sample_size} samples`);
        setText('class-runtime', `Runtime: ${data.classification.runtime_status}`);

        setText('nlp-best-model', data.nlp.best_model);
        setText('nlp-best-acc', `${(data.nlp.best_accuracy * 100).toFixed(1)}% accuracy`);
        setText('nlp-runtime', `Runtime: ${data.nlp.runtime_status}`);

        setText('cluster-geo-count', data.clustering.n_clusters);
        setText('cluster-bldg-count', data.clustering.building_clusters);
        setText('cluster-runtime', `Runtime: ${data.clustering.runtime_status}`);

        setText('cnn-runtime', `Runtime: ${data.cnn.runtime_status}`);

        renderModelTable('class-model-table', data.classification.models_compared);
        renderModelTable('nlp-model-table', data.nlp.models_compared);
        renderModelTable('cnn-model-table', data.cnn.models_compared);
        renderModelTable('cluster-model-table', data.clustering.models_compared);

        createChart('chart-class-accuracy', {
            type: 'bar',
            data: {
                labels: data.classification.models_compared.map((m) => m.name),
                datasets: [{
                    label: 'Accuracy',
                    data: data.classification.models_compared.map((m) => m.accuracy ? m.accuracy * 100 : 0),
                    backgroundColor: '#60a5fa'
                }]
            },
            options: {responsive:true, scales:{y:{beginAtZero:true, max:100}}}
        });

        createChart('chart-class-types', {
            type: 'doughnut',
            data: {
                labels: data.classification.models_compared.map((m) => m.type),
                datasets: [{
                    data: data.classification.models_compared.map((m) => m.accuracy ? m.accuracy * 100 : 0),
                    backgroundColor: ['#60a5fa','#34d399','#f59e0b','#f97316']
                }]
            },
            options: {responsive:true}
        });

        createChart('chart-nlp-accuracy', {
            type: 'bar',
            data: {
                labels: data.nlp.models_compared.map((m) => m.name),
                datasets: [{
                    label: 'Accuracy',
                    data: data.nlp.models_compared.map((m) => m.accuracy ? m.accuracy * 100 : 0),
                    backgroundColor: '#8b5cf6'
                }]
            },
            options: {responsive:true, scales:{y:{beginAtZero:true, max:100}}}
        });

        createChart('chart-nlp-methods', {
            type: 'radar',
            data: {
                labels: data.nlp.models_compared.map((m) => m.name),
                datasets: [{
                    label: 'Estimated Accuracy',
                    data: data.nlp.models_compared.map((m) => m.accuracy ? m.accuracy * 100 : 0),
                    backgroundColor: 'rgba(59,130,246,0.3)',
                    borderColor: '#3b82f6',
                    pointBackgroundColor: '#fff'
                }]
            },
            options: {responsive:true, scales:{r:{beginAtZero:true, max:100}}}
        });

        createChart('chart-cnn-accuracy', {
            type: 'bar',
            data: {
                labels: data.cnn.models_compared.map((m) => m.name),
                datasets: [{
                    label: 'Accuracy',
                    data: data.cnn.models_compared.map((m) => m.accuracy ? m.accuracy * 100 : 0),
                    backgroundColor: '#ec4899'
                }]
            },
            options: {responsive:true, scales:{y:{beginAtZero:true, max:100}}}
        });

        createChart('chart-cnn-classes', {
            type: 'bar',
            data: {
                labels: data.cnn.classes,
                datasets: [{
                    label: 'Class Support',
                    data: data.cnn.classes.map(() => 20),
                    backgroundColor: ['#ef4444','#3b82f6','#10b981','#f59e0b','#a855f7']
                }]
            },
            options: {responsive:true, scales:{y:{beginAtZero:true, max:100}}, plugins:{legend:{display:false}}}
        });

        createChart('chart-cluster-silhouette', {
            type: 'bar',
            data: {
                labels: data.clustering.models_compared.map((m) => m.name),
                datasets: [{
                    label: 'Silhouette Score',
                    data: data.clustering.models_compared.map((m) => m.silhouette ? m.silhouette * 100 : 0),
                    backgroundColor: '#f97316'
                }]
            },
            options: {responsive:true, scales:{y:{beginAtZero:true, max:100}}}
        });

        createChart('chart-cluster-radar', {
            type: 'radar',
            data: {
                labels: data.clustering.models_compared.map((m) => m.name),
                datasets: [{
                    label: 'Silhouette Score',
                    data: data.clustering.models_compared.map((m) => m.silhouette ? m.silhouette * 100 : 0),
                    backgroundColor: 'rgba(251,146,60,0.3)',
                    borderColor: '#f97316',
                    pointBackgroundColor: '#fff'
                }]
            },
            options: {responsive:true, scales:{r:{beginAtZero:true, max:100}}}
        });

        createChart('chart-risk-timeline', {
            type: 'line',
            data: {
                labels: data.event_history.map((item) => new Date(item.timestamp * 1000).toLocaleTimeString()),
                datasets: [{
                    label: 'Risk Probability',
                    data: data.event_history.map((item) => item.final_probability * 100),
                    fill: true,
                    borderColor: '#22c55e',
                    backgroundColor: 'rgba(34,197,94,0.2)',
                    tension: 0.3
                }]
            },
            options: {responsive:true, scales:{y:{beginAtZero:true, max:100}}}
        });
    }

    async function loadAnalytics() {
        try {
            const response = await fetch('/api/model_analytics');
            const data = await response.json();
            renderAnalytics(data);
        } catch (error) {
            console.error('Failed to load model analytics:', error);
        }
    }

    loadAnalytics();

    const playgroundHistory = [];
    const historyList = document.getElementById('history-list');
    renderHistory();

    function addHistoryEntry(result, context) {
        const entry = {
            timestamp: Date.now(),
            context,
            result,
        };
        playgroundHistory.unshift(entry);
        if (playgroundHistory.length > 10) playgroundHistory.pop();
        renderHistory();
    }

    function renderHistory() {
        if (!historyList) return;
        if (!playgroundHistory.length) {
            historyList.innerHTML = '<p class="placeholder-text">No predictions saved yet.</p>';
            return;
        }

        historyList.innerHTML = playgroundHistory.map((entry) => {
            const time = new Date(entry.timestamp).toLocaleTimeString();
            const label = entry.context || 'Prediction';
            const summary = typeof entry.result === 'object' ? JSON.stringify(entry.result, null, 2) : entry.result;
            return `
                <div class="history-item">
                    <div class="history-meta">
                        <span>${label}</span>
                        <small>${time}</small>
                    </div>
                    <pre>${summary}</pre>
                </div>
            `;
        }).join('');
    }

    function downloadFile(url) {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.setAttribute('download', '');
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    }

    function showResult(data, imageUrl) {
        const hasImage = imageUrl || data.preview_url || data.damage_preview;
        const preview = imageUrl || data.preview_url || data.damage_preview;
        const isGan = data.model === 'dcgan' || !!data.preview_url || !!data.damage_preview;
        const isFusion = data && data.status && data.breakdown;
        let html = '';

        if (isGan) {
            html += `<div class="result-summary"><strong>GAN Preview</strong><p class="result-note">Synthetic damage preview generated by the DCGAN pipeline.</p></div>`;
            if (preview) {
                html += `<img src="${preview}" class="damage-preview result-image" alt="GAN preview">`;
            }
            html += `<pre>${JSON.stringify(data, null, 2)}</pre>`;
        } else if (isFusion) {
            html += `<div class="result-summary"><strong>${data.status || 'Fusion'} Result</strong><p class="result-note">Final risk score and model breakdown for this incident.</p></div>`;
            html += `<div class="detail-row"><span class="detail-label">Final Probability</span><span class="detail-value">${((data.final_probability || 0) * 100).toFixed(1)}%</span></div>`;
            html += `<div class="detail-row"><span class="detail-label">Status</span><span class="detail-value">${data.status || 'Unknown'}</span></div>`;
            Object.entries(data.breakdown || {}).forEach(([key, value]) => {
                html += `<div class="detail-row"><span class="detail-label">${key.replace(/_/g, ' ')}</span><span class="detail-value">${value}</span></div>`;
            });
            if (preview) {
                html += `<img src="${preview}" class="damage-preview result-image" alt="Damage preview">`;
            }
            html += `<pre>${JSON.stringify(data, null, 2)}</pre>`;
        } else {
            if (hasImage) {
                html += `<img src="${preview}" class="damage-preview result-image" alt="Preview">`;
            }
            html += `<pre>${JSON.stringify(data, null, 2)}</pre>`;
        }

        resultBox.innerHTML = html;
    }

    async function postJson(url, body) {
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        return response.json();
    }

    document.getElementById('btn-nlp')?.addEventListener('click', async () => {
        const text = document.getElementById('nlp-text').value;
        const data = await postJson('/api/predict/nlp', { text });
        showResult(data);
        addHistoryEntry(data, 'NLP');
    });

    document.getElementById('btn-classification')?.addEventListener('click', async () => {
        const text = document.getElementById('class-text').value;
        const data = await postJson('/api/predict/classification', { text });
        showResult(data);
        addHistoryEntry(data, 'Classification');
    });

    // Sidebar page navigation
    const navItems = document.querySelectorAll('.nav-item[data-page]');
    const pages = document.querySelectorAll('.page');
    const pageTitle = document.getElementById('page-title');

    const pageTitles = {
        overview: 'Dashboard Overview',
        classification: 'Classification',
        nlp: 'NLP Analysis',
        cnn: 'CNN / Vision',
        clustering: 'Clustering',
        playground: 'Model Playground'
    };

    const activatePage = (pageKey) => {
        pages.forEach((page) => {
            page.classList.toggle('active', page.id === `page-${pageKey}`);
        });
        navItems.forEach((nav) => {
            nav.classList.toggle('active', nav.dataset.page === pageKey);
        });
        if (pageTitle) {
            pageTitle.textContent = pageTitles[pageKey] || 'EWS Nexus';
        }
    };

    navItems.forEach((nav) => {
        nav.addEventListener('click', () => {
            activatePage(nav.dataset.page);
        });
    });

    document.getElementById('btn-cnn')?.addEventListener('click', async () => {
        const file = document.getElementById('cnn-image').files[0];
        if (!file) return alert('Select an image');
        const form = new FormData();
        form.append('image', file);
        const response = await fetch('/api/predict/image', { method: 'POST', body: form });
        const data = await response.json();
        showResult(data);
        addHistoryEntry(data, 'CNN Image');
    });

    document.getElementById('btn-cluster')?.addEventListener('click', async () => {
        const data = await postJson('/api/predict/cluster', {
            lat: document.getElementById('cluster-lat').value,
            lon: document.getElementById('cluster-lon').value,
            magnitude: document.getElementById('cluster-mag').value,
        });
        showResult(data);
        addHistoryEntry(data, 'Clustering');
    });

    document.getElementById('btn-gan')?.addEventListener('click', async () => {
        const form = new FormData();
        const file = document.getElementById('gan-image').files[0];
        if (file) form.append('image', file);
        const response = await fetch('/api/predict/gan', { method: 'POST', body: form });
        const data = await response.json();
        showResult(data, data.preview_url);
        addHistoryEntry(data, 'GAN');
    });

    document.getElementById('btn-fusion')?.addEventListener('click', async () => {
        const form = new FormData();
        form.append('text', document.getElementById('fusion-text').value);
        form.append('lat', document.getElementById('fusion-lat').value);
        form.append('lon', document.getElementById('fusion-lon').value);
        form.append('magnitude', document.getElementById('fusion-mag').value);
        const img = document.getElementById('fusion-image').files[0];
        if (img) form.append('image', img);
        const response = await fetch('/api/predict/fusion', { method: 'POST', body: form });
        const data = await response.json();
        showResult(data);
        addHistoryEntry(data, 'Fusion');
    });

    document.getElementById('btn-download-events')?.addEventListener('click', () => {
        downloadFile('/api/export_events_csv');
    });

    document.getElementById('btn-export-summary')?.addEventListener('click', async () => {
        try {
            const response = await fetch('/api/model_summary');
            const data = await response.json();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = 'ews_model_summary.json';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            console.error('Export summary failed:', error);
        }
    });

    document.getElementById('btn-generate-report')?.addEventListener('click', () => {
        window.print();
    });

    document.getElementById('btn-open-agent')?.addEventListener('click', () => {
        activatePage('playground');
        document.getElementById('pgtab-agent')?.click();
    });

    document.getElementById('btn-open-raw')?.addEventListener('click', () => {
        activatePage('playground');
        document.getElementById('pgtab-class')?.click();
    });

    document.getElementById('btn-agent')?.addEventListener('click', async () => {
        const form = new FormData();
        form.append('message', document.getElementById('agent-message').value);
        form.append('lat', document.getElementById('agent-lat').value);
        form.append('lon', document.getElementById('agent-lon').value);
        form.append('feature_text', document.getElementById('agent-features').value);
        const img = document.getElementById('agent-image').files[0];
        if (img) form.append('image', img);
        const response = await fetch('/api/agent', { method: 'POST', body: form });
        const data = await response.json();
        showResult(data);
        addHistoryEntry(data, 'Agent AI');
    });

    if(btnRetrain) {
        btnRetrain.addEventListener('click', async () => {
            btnRetrain.disabled = true;
            btnRetrain.textContent = 'Processing Retrain Batch... (Simulated)';
            retrainStatus.style.display = 'block';
            retrainStatus.style.color = '#4f46e5';
            retrainStatus.textContent = 'Extracting logs and fine-tuning models...';
            
            try {
                const response = await fetch('/api/trigger_retrain', { method: 'POST' });
                const result = await response.json();
                
                if (result.status === 'success') {
                    retrainStatus.style.color = '#10b981';
                    retrainStatus.textContent = `Success: ${result.message}`;
                } else {
                    retrainStatus.style.color = '#ef4444';
                    retrainStatus.textContent = `Error: ${result.message}`;
                }
            } catch (err) {
                retrainStatus.style.color = '#ef4444';
                retrainStatus.textContent = 'Network error triggering retrain.';
            } finally {
                btnRetrain.disabled = false;
                btnRetrain.textContent = 'Trigger Weekly Retrain Batch';
            }
        });
    }
});
