// Variáveis Globais
let rawData = [];
let chartInstance = null;
const BASELINE_MS = 40; 
const THRESHOLD_MS = 100; // Limite para considerar "Processo Rodando"

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('csvFile').addEventListener('change', handleFileUpload);
    document.getElementById('btnGenerateSample').addEventListener('click', generateSampleData);
    document.getElementById('filterDate').addEventListener('change', applyFilters);
    document.getElementById('minMS').addEventListener('change', applyFilters);
    document.getElementById('startTime').addEventListener('change', applyFilters);
    document.getElementById('endTime').addEventListener('change', applyFilters);
});

function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(event) { processCSV(event.target.result); };
    reader.readAsText(file);
}

function processCSV(text) {
    const lines = text.split('\n');
    rawData = [];
    const uniqueDates = new Set();

    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const cols = line.split(','); 
        if (cols.length < 4) continue;

        const dataStr = cols[0].trim();
        const inicioStr = cols[1].trim();
        const ms = parseFloat(cols[3].trim());

        if (dataStr && inicioStr && !isNaN(ms)) {
            uniqueDates.add(dataStr);
            const timeParts = inicioStr.split(':');
            const dummyDate = new Date(2000, 0, 1, timeParts[0], timeParts[1], timeParts[2] || 0);

            rawData.push({
                originalDate: dataStr,
                timeString: inicioStr,
                ms: ms,
                x: dummyDate,
                y: ms,
                hour: parseInt(timeParts[0]),
                minute: parseInt(timeParts[1]),
                totalMinutes: parseInt(timeParts[0]) * 60 + parseInt(timeParts[1])
            });
        }
    }
    populateDateFilter(Array.from(uniqueDates));
    applyFilters();
}

function populateDateFilter(dates) {
    const select = document.getElementById('filterDate');
    select.innerHTML = '<option value="all">Todos os dias (Sobreposição)</option>';
    dates.sort().forEach(date => {
        const option = document.createElement('option');
        option.value = date;
        option.innerText = date;
        select.appendChild(option);
    });
}

function applyFilters() {
    const dateFilter = document.getElementById('filterDate').value;
    const minMS = parseFloat(document.getElementById('minMS').value) || 0;
    
    const startInput = document.getElementById('startTime').value.split(':');
    const endInput = document.getElementById('endTime').value.split(':');
    
    const startTime = new Date(2000, 0, 1, startInput[0], startInput[1]);
    const endTime = new Date(2000, 0, 1, endInput[0], endInput[1]);

    const filteredData = rawData.filter(item => {
        if (dateFilter !== 'all' && item.originalDate !== dateFilter) return false;
        if (item.ms < minMS) return false;
        if (item.x < startTime || item.x > endTime) return false;
        return true;
    });
    
    updateChart(filteredData, startTime, endTime);
    generateInsights(filteredData);
}

function generateInsights(data) {
    const statsBox = document.getElementById('analysis-box');
    const statsContent = document.getElementById('analysis-content');
    const patternBox = document.getElementById('pattern-box');
    const patternContent = document.getElementById('pattern-content');
    
    if (data.length === 0) {
        statsBox.style.display = 'none';
        patternBox.style.display = 'none';
        return;
    }

    statsBox.style.display = 'block';
    patternBox.style.display = 'block';

    // --- PARTE 1: ESTATÍSTICAS GERAIS ---
    let maxMS = 0;
    let totalMS = 0;
    let countHighLatency = 0;
    
    const hoursMap = {}; 
    const quarterMap = {};
    const minuteBuckets = new Array(1440).fill(0).map(() => ({ sum: 0, count: 0 }));

    data.forEach(d => {
        if (d.ms > maxMS) maxMS = d.ms;
        totalMS += d.ms;
        if (d.ms > 1000) countHighLatency++;

        // Hora Cheia
        if (!hoursMap[d.hour]) hoursMap[d.hour] = { sum: 0, count: 0 };
        hoursMap[d.hour].sum += d.ms;
        hoursMap[d.hour].count++;

        // Range 15 min
        const quarterStart = Math.floor(d.minute / 15) * 15; 
        const quarterKey = `${d.hour.toString().padStart(2, '0')}:${quarterStart.toString().padStart(2, '0')}`;
        if (!quarterMap[quarterKey]) quarterMap[quarterKey] = { sum: 0, count: 0 };
        quarterMap[quarterKey].sum += d.ms;
        quarterMap[quarterKey].count++;

        // Minuto a Minuto (Para detecção de rotina)
        if (d.totalMinutes >= 0 && d.totalMinutes < 1440) {
            minuteBuckets[d.totalMinutes].sum += d.ms;
            minuteBuckets[d.totalMinutes].count++;
        }
    });

    const avgMS = (totalMS / data.length).toFixed(0);
    const highLatencyPercent = ((countHighLatency / data.length) * 100).toFixed(1);

    // Calcular Pior Hora
    let worstHour = null; let maxAvgHour = 0;
    for (const [hour, stats] of Object.entries(hoursMap)) {
        const avg = stats.sum / stats.count;
        if (avg > maxAvgHour) { maxAvgHour = avg; worstHour = hour; }
    }

    // Calcular Pior 15 min
    let worstQuarterKey = null; let maxAvgQuarter = 0;
    for (const [key, stats] of Object.entries(quarterMap)) {
        const avg = stats.sum / stats.count;
        if (avg > maxAvgQuarter) { maxAvgQuarter = avg; worstQuarterKey = key; }
    }

    // Gerar HTML Estatísticas
    let statsHtml = `
        <div class="insight-item">⚠️ Pico máximo: <span class="insight-highlight">${maxMS}ms</span>.</div>
        <div class="insight-item">📉 Média geral: <span class="insight-highlight">${avgMS}ms</span>.</div>
    `;

    if (worstHour !== null) {
        statsHtml += `<div class="insight-item">🕒 <strong>Pior Hora Cheia:</strong> ~<span class="insight-highlight">${worstHour}:00</span> (Média: ${maxAvgHour.toFixed(0)}ms).</div>`;
    }

    if (worstQuarterKey) {
        const [h, m] = worstQuarterKey.split(':').map(Number);
        let endH = h; let endM = m + 15;
        if (endM === 60) { endM = 0; endH = (endH + 1) % 24; }
        const rangeString = `${worstQuarterKey} às ${endH.toString().padStart(2,'0')}:${endM.toString().padStart(2,'0')}`;
        statsHtml += `<div class="insight-item">⏱️ <strong>Pior Range (15min):</strong> <span class="insight-highlight">${rangeString}</span> (Média: ${maxAvgQuarter.toFixed(0)}ms).</div>`;
    }

    statsContent.innerHTML = statsHtml;


    // --- PARTE 2: DETECÇÃO DE ROTINA ---
    let processesFound = [];
    let currentSequence = { active: false, start: 0, end: 0, sum: 0, count: 0 };

    for (let m = 0; m < 1440; m++) {
        let bucketAvg = 0;
        if (minuteBuckets[m].count > 0) bucketAvg = minuteBuckets[m].sum / minuteBuckets[m].count;

        if (bucketAvg > THRESHOLD_MS) {
            if (!currentSequence.active) {
                currentSequence.active = true;
                currentSequence.start = m;
                currentSequence.sum = bucketAvg;
                currentSequence.count = 1;
            } else {
                currentSequence.sum += bucketAvg;
                currentSequence.count++;
            }
        } else {
            if (currentSequence.active) {
                currentSequence.end = m - 1;
                if ((currentSequence.end - currentSequence.start) >= 5) {
                    processesFound.push({...currentSequence});
                }
                currentSequence.active = false;
            }
        }
    }
    if (currentSequence.active && (1439 - currentSequence.start) >= 5) {
        currentSequence.end = 1439;
        processesFound.push({...currentSequence});
    }

    processesFound.sort((a, b) => (b.sum / b.count) - (a.sum / a.count));
    const topProcess = processesFound.length > 0 ? processesFound[0] : null;

    let patternHtml = '';
    if (topProcess) {
        const startH = Math.floor(topProcess.start / 60).toString().padStart(2, '0');
        const startM = (topProcess.start % 60).toString().padStart(2, '0');
        const endH = Math.floor(topProcess.end / 60).toString().padStart(2, '0');
        const endM = (topProcess.end % 60).toString().padStart(2, '0');
        const processAvg = (topProcess.sum / topProcess.count).toFixed(0);
        const duration = topProcess.end - topProcess.start;

        patternHtml = `
        <div class="insight-item">
            Parece haver uma rotina recorrente rodando entre <span class="insight-highlight">${startH}:${startM}</span> e <span class="insight-highlight">${endH}:${endM}</span>.
        </div>
        <div class="insight-item">
            📅 Duração Estimada: <strong>${duration} minutos</strong>.<br>
            📉 Latência Média no período: <strong>${processAvg}ms</strong>.
        </div>`;
    } else {
        patternHtml = `<div class="insight-item">✅ Nenhum padrão de longa duração (>5min) detectado com os filtros atuais.</div>`;
    }

    patternContent.innerHTML = patternHtml;
}

function updateChart(data, minTime, maxTime) {
    const ctx = document.getElementById('performanceChart').getContext('2d');
    if (chartInstance) chartInstance.destroy();

    const colors = data.map(d => d.ms > 1000 ? 'rgba(239, 68, 68, 0.7)' : (d.ms > THRESHOLD_MS ? 'rgba(245, 158, 11, 0.7)' : 'rgba(59, 130, 246, 0.6)'));

    chartInstance = new Chart(ctx, {
        type: 'scatter',
        data: {
            datasets: [{
                label: 'Latência (ms)',
                data: data,
                backgroundColor: colors,
                pointRadius: 4,
                pointHoverRadius: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 400 },
            scales: {
                x: {
                    type: 'time',
                    time: {
                        unit: 'hour',
                        displayFormats: { hour: 'HH:mm' },
                        tooltipFormat: 'HH:mm' // Formato usado internamente, mas vamos sobrescrever o título visual
                    },
                    title: { display: true, text: 'Horário do Dia' },
                    min: minTime,
                    max: maxTime
                },
                y: {
                    beginAtZero: true,
                    title: { display: true, text: 'Tempo de Carregamento (ms)' },
                    grid: {
                        color: (context) => context.tick.value === BASELINE_MS ? '#10b981' : 'rgba(0,0,0,0.1)',
                        lineWidth: (context) => context.tick.value === BASELINE_MS ? 2 : 1
                    }
                }
            },
            plugins: {
                tooltip: {
                    callbacks: {
                        // AQUI ESTÁ A CORREÇÃO:
                        // Em vez de deixar o gráfico pegar a data "fictícia" do eixo X,
                        // forçamos ele a ler a 'originalDate' que veio do seu CSV.
                        title: function(context) {
                            const p = context[0].raw;
                            return `${p.originalDate} às ${p.timeString}`;
                        },
                        label: function(context) {
                            const p = context.raw;
                            return `Tempo: ${p.ms}ms`;
                        }
                    }
                }
            }
        }
    });
}

function generateSampleData() {
    let csvContent = "DATA,INICIO,FIM,TEMPO DE CARREGAMENTO\n";
    const baseDate = new Date();
    
    for (let d = 0; d < 5; d++) { 
        let currentDate = new Date(baseDate);
        currentDate.setDate(baseDate.getDate() - d);
        const dateStr = currentDate.toISOString().split('T')[0];

        for (let i = 0; i < 150; i++) {
            let h = Math.floor(Math.random() * 24);
            let m = Math.floor(Math.random() * 60);
            
            let ms = 30 + Math.floor(Math.random() * 30); 

            // CASO 1: Rotina Longa (Backup) - Vai para a Div Azul
            if (h === 3 && m >= 0 && m <= 45) {
                ms = 300 + Math.floor(Math.random() * 500); 
            }

            // CASO 2: Pico Curto (Usuário) - Vai para a Div Vermelha (15 min range)
            if (h === 10 && m >= 0 && m <= 10) {
                 ms = 2000 + Math.floor(Math.random() * 1000); 
            }

            let timeStr = `${h.toString().padStart(2,0)}:${m.toString().padStart(2,0)}:00`;
            csvContent += `${dateStr},${timeStr},${timeStr},${ms}\n`;
        }
    }
    processCSV(csvContent);
}