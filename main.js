import Chart from 'chart.js/auto';

const charts = new Map();

function readings(sheet, metric) {
  const points = sheet[metric] ?? [];
  return points
    .filter(point => point.date)
    .map(({ date, value }) => ({
      date,
      value: Number.isFinite(value) ? value : null,
    }));
}

function draw(id, type, unit, datasets) {
  const green = '#25845a';
  datasets = datasets.map(dataset => ({
    ...dataset,
    borderColor: dataset.borderColor ?? green,
    backgroundColor: dataset.backgroundColor ?? dataset.borderColor ?? green,
    borderWidth: dataset.borderWidth ?? 2.5,
    pointRadius: dataset.pointRadius ?? (type === 'line' ? 2 : 0),
    pointHoverRadius: 5,
    pointBackgroundColor: dataset.borderColor ?? green,
    tension: 0,
    borderRadius: type === 'bar' ? 5 : undefined,
  }));
  charts.get(id)?.destroy();
  const chart = new Chart(document.getElementById(id), {
    type,
    data: { datasets },
    options: {
      maintainAspectRatio: false,
      parsing: { xAxisKey: 'date', yAxisKey: 'value' },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: '#c5d3c9',
            usePointStyle: true,
            pointStyle: 'line',
            boxWidth: 18,
            boxHeight: 8,
            padding: 12,
            font: { size: 11 },
          },
        },
        tooltip: {
          backgroundColor: '#25332a',
          titleColor: '#e8f1eb',
          bodyColor: '#d3e2d8',
          borderColor: '#45594b',
          borderWidth: 1,
          padding: 10,
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(190, 215, 198, 0.08)' },
          ticks: { color: '#b7c5bb', maxRotation: 35, minRotation: 0, autoSkip: true,
            font: { size: 11 },
            callback(value) {
              const label = this.getLabelForValue(value);
              if (!/^\d{4}-\d{2}-\d{2}$/.test(label)) return label;
              const weekday = new Intl.DateTimeFormat('et-EE', {
                weekday: 'short', timeZone: 'UTC',
              }).format(new Date(`${label}T00:00:00Z`));
              return `${label.slice(5)} (${weekday})`;
            },
          },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: unit, color: '#aebfb3' },
          ticks: { color: '#9eafa3' },
          grid: { color: 'rgba(190, 215, 198, 0.08)' },
        },
      },
    },
  });
  charts.set(id, chart);
}
function participantDatasets(sheets, metric) {
  const dates = new Set();
  const participants = sheets.map(sheet => {
    const byDate = new Map();
    for (const { date, value } of readings(sheet, metric)) {
      dates.add(date);
      byDate.set(date, value);
    }
    return { name: sheet.name, byDate };
  });

  const calendar = [...dates].sort();
  return participants.map(({ name, byDate }, index) => {
    const color = index === 0
      ? '#25845a'
      : `hsl(${Math.floor(Math.random() * 360)}, 65%, 40%)`;
    return {
    label: name,
    data: calendar.map(date => ({ date, value: byDate.get(date) ?? null })),
    borderColor: color,
    backgroundColor: color,
    borderWidth: index === 0 ? 2.5 : 1.5,
    pointRadius: 0,
    pointHoverRadius: 4,
    spanGaps: false,
    };
  });
}

function summarizeParticipants(sheets, metric, unit) {
  const averages = sheets.map(sheet => {
    const values = readings(sheet, metric)
      .map(point => point.value)
      .filter(Number.isFinite);
    return {
      name: sheet.name,
      average: values.length
        ? values.reduce((total, value) => total + value, 0) / values.length
        : null,
    };
  }).filter(person => person.average !== null);

  const summary = document.getElementById(`${metric === 'steps_count' ? 'steps' : 'minutes'}-summary`);
  if (!averages.length) {
    summary.textContent = `No numeric ${unit} readings are available to summarize.`;
    return;
  }

  const highest = averages.reduce((best, person) => person.average > best.average ? person : best);
  const values = averages.map(person => person.average);
  const groupAverage = values.reduce((total, value) => total + value, 0) / values.length;
  const formatter = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
  summary.textContent = `${highest.name} has the highest average (${formatter.format(highest.average)} ${unit} per day). Across ${averages.length} participants, the average is ${formatter.format(groupAverage)} ${unit} per person per day.`;
}

async function drawCharts() {
  const response = await fetch('/api/data');
  const sheets = await response.json();
  if (!response.ok) throw new Error(sheets.error);

  if (sheets.length === 0) return;

  const selector = document.getElementById('person-select');
  for (const [index, sheet] of sheets.entries()) {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = sheet.name;
    selector.append(option);
  }

  function drawPerson(index) {
    const person = sheets[index];
    draw('steps', 'bar', 'Steps', [
      { label: person.name, data: readings(person, 'steps_count') },
    ]);
    draw('minutes', 'line', 'Minutes', [
      { label: person.name, data: readings(person, 'screen_total_min') },
    ]);
  }

  drawPerson(0);
  selector.addEventListener('change', () => drawPerson(Number(selector.value)));

  draw('all-steps', 'line', 'Steps', participantDatasets(sheets, 'steps_count'));
  draw('all-minutes', 'line', 'Minutes', participantDatasets(sheets, 'screen_total_min'));
  summarizeParticipants(sheets, 'steps_count', 'steps');
  summarizeParticipants(sheets, 'screen_total_min', 'minutes');

  const stepsByDate = new Map();
  for (const sheet of sheets) {
    for (const { date, value } of readings(sheet, 'steps_count')) {
      if (!stepsByDate.has(date)) stepsByDate.set(date, []);
      if (value !== null) stepsByDate.get(date).push(value);
    }
  }

  const dates = [...stepsByDate.keys()].sort();
  const totals = [];
  const means = [];
  for (const date of dates) {
    const values = stepsByDate.get(date);
    const sum = values.reduce((total, value) => total + value, 0);
    totals.push({ date, value: values.length ? sum : null });
    means.push({ date, value: values.length ? sum / values.length : null });
  }

  draw('total', 'bar', 'Steps', [{ label: 'Class total', data: totals }]);

  const minutesByDate = new Map();
  for (const sheet of sheets) {
    for (const { date, value } of readings(sheet, 'screen_total_min')) {
      if (!minutesByDate.has(date)) minutesByDate.set(date, []);
      if (value !== null) minutesByDate.get(date).push(value);
    }
  }
  const totalMinutes = [...minutesByDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({
    date, value: values.length ? values.reduce((sum, value) => sum + value, 0) : null,
  }));
  draw('total-minutes', 'bar', 'Minutes', [{ label: 'Class total screen time', data: totalMinutes }]);
  draw('mean', 'line', 'Steps', [{ label: 'Mean per participant', data: means }]);

  const medianDates = [...minutesByDate.keys()].sort();
  const medians = medianDates.map(date => {
    const values = [...minutesByDate.get(date)].sort((a, b) => a - b);
    if (values.length === 0) return { date, value: null };

    const middle = Math.floor(values.length / 2);
    let median = values[middle];
    if (values.length % 2 === 0) median = (values[middle - 1] + values[middle]) / 2;
    return { date, value: median };
  });
  draw('median', 'line', 'Minutes', [{ label: 'Median screen time per participant', data: medians }]);

  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekdayTotals = Array.from({ length: 7 }, () => ({ sum: 0, count: 0 }));
  for (const sheet of sheets) {
    for (const point of readings(sheet, 'steps_count')) {
      if (point.value === null) continue;
      const dayIndex = new Date(`${point.date}T00:00:00Z`).getUTCDay();
      weekdayTotals[dayIndex].sum += point.value;
      weekdayTotals[dayIndex].count++;
    }
  }
  const weekdayData = weekdayNames.slice(1).concat(weekdayNames[0]).map((day, index) => {
    const stats = weekdayTotals[(index + 1) % 7];
    return { date: day, value: stats.count ? stats.sum / stats.count : null };
  });
  draw('weekday', 'bar', 'Average steps', [{ label: 'Average steps', data: weekdayData }]);
}

drawCharts().catch(error => {
  document.querySelector('#error').textContent = error.message;
});
