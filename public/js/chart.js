(function attachChart(window) {
  const pond = window.IotPond;
  const {
    PARAM_CONFIG,
    state,
    dom,
    formatDateTime,
    formatValue,
    getCurrentHistory,
    getLatestValue,
    getRangeDataset
  } = pond;

  function drawSparkline(svgElement, data, color, gradientId) {
    if (!svgElement || data.length === 0) {
      return;
    }

    const width = 200;
    const height = 36;
    const values = data.map(item => item.value);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const range = maxValue - minValue || 1;

    const points = values.map((value, index) => {
      const x = (index / Math.max(values.length - 1, 1)) * width;
      const y = height - 4 - ((value - minValue) / range) * (height - 8);
      return [x, y];
    });

    let path = `M ${points[0][0]},${points[0][1]}`;
    for (let index = 1; index < points.length; index += 1) {
      const prev = points[index - 1];
      const current = points[index];
      const cp1x = prev[0] + (current[0] - prev[0]) / 3;
      const cp2x = current[0] - (current[0] - prev[0]) / 3;
      path += ` C ${cp1x},${prev[1]} ${cp2x},${current[1]} ${current[0]},${current[1]}`;
    }

    const fill = `${path} L ${points[points.length - 1][0]},${height} L ${points[0][0]},${height} Z`;

    svgElement.innerHTML = `
      <defs>
        <linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.4"></stop>
          <stop offset="100%" stop-color="${color}" stop-opacity="0"></stop>
        </linearGradient>
      </defs>
      <path d="${fill}" fill="url(#${gradientId})"></path>
      <path d="${path}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path>
    `;
  }

  function renderSparklines() {
    const history24 = state.historyByRange.get('24j') || getCurrentHistory();
    const latestSlices = {
      ph: getRangeDataset(history24, 'ph').slice(-12),
      tds: getRangeDataset(history24, 'tds').slice(-12),
      suhu: getRangeDataset(history24, 'suhu').slice(-12)
    };

    drawSparkline(dom.phSparkline, latestSlices.ph, PARAM_CONFIG.ph.color, 'phGradSpark');
    drawSparkline(dom.tdsSparkline, latestSlices.tds, PARAM_CONFIG.tds.color, 'tdsGradSpark');
    drawSparkline(dom.suhuSparkline, latestSlices.suhu, PARAM_CONFIG.suhu.color, 'suhuGradSpark');
  }

  function renderStatPanel(param, dataset) {
    const latestValue = getLatestValue(param);
    const values = dataset.map(item => item.value);
    const config = PARAM_CONFIG[param];

    dom.statCurrent.textContent = latestValue == null ? '--' : formatValue(param, latestValue);
    dom.statCurrent.style.color = config.accentVar;
    dom.statUnit.textContent = config.unit;

    if (values.length === 0) {
      dom.statAvg.textContent = '--';
      dom.statMin.textContent = '--';
      dom.statMax.textContent = '--';
      dom.statMinTime.textContent = '-';
      dom.statMaxTime.textContent = '-';
      dom.statAvgBar.style.width = '0%';
      return;
    }

    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const minEntry = dataset.find(item => item.value === min);
    const maxEntry = dataset.find(item => item.value === max);
    const range = max - min || 1;
    const latestPosition = latestValue == null ? 0 : ((latestValue - min) / range) * 100;

    dom.statAvg.textContent = formatValue(param, avg);
    dom.statMin.textContent = formatValue(param, min);
    dom.statMax.textContent = formatValue(param, max);
    dom.statMinTime.textContent = minEntry ? formatDateTime(minEntry.time) : '-';
    dom.statMaxTime.textContent = maxEntry ? formatDateTime(maxEntry.time) : '-';
    dom.statAvgBar.style.width = `${Math.max(0, Math.min(100, latestPosition))}%`;
  }

  function renderChart() {
    const dataset = getRangeDataset(getCurrentHistory(), state.currentParam);
    const config = PARAM_CONFIG[state.currentParam];

    if (dataset.length === 0) {
      dom.chartGrid.innerHTML = '';
      dom.chartArea.innerHTML = '';
      dom.chartAxes.innerHTML = '';
      renderStatPanel(state.currentParam, dataset);
      state.chartMeta = null;
      return;
    }

    const width = 700;
    const height = 280;
    const padL = 52;
    const padR = 16;
    const padT = 14;
    const padB = 36;
    const chartWidth = width - padL - padR;
    const chartHeight = height - padT - padB;

    const values = dataset.map(item => item.value);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const range = maxValue - minValue || 1;
    const paddedMin = minValue - range * 0.15;
    const paddedMax = maxValue + range * 0.15;

    let gridHtml = '';
    let axesHtml = '';
    const yTicks = 5;

    for (let index = 0; index <= yTicks; index += 1) {
      const value = paddedMin + (paddedMax - paddedMin) * (index / yTicks);
      const y = padT + chartHeight - (index / yTicks) * chartHeight;
      gridHtml += `<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#1e2d45" stroke-width="1" stroke-dasharray="3,4"></line>`;
      axesHtml += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" fill="#556480" font-size="10" font-family="JetBrains Mono,monospace">${formatValue(state.currentParam, value)}</text>`;
    }

    const xStep = Math.max(1, Math.floor(dataset.length / 8));
    for (let index = 0; index < dataset.length; index += xStep) {
      const x = padL + (index / Math.max(dataset.length - 1, 1)) * chartWidth;
      axesHtml += `<text x="${x}" y="${height - 6}" text-anchor="middle" fill="#556480" font-size="10" font-family="JetBrains Mono,monospace">${formatDateTime(dataset[index].time).replace(' WIB', '')}</text>`;
    }

    axesHtml += `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + chartHeight}" stroke="#1e2d45" stroke-width="1"></line>`;
    axesHtml += `<line x1="${padL}" y1="${padT + chartHeight}" x2="${width - padR}" y2="${padT + chartHeight}" stroke="#1e2d45" stroke-width="1"></line>`;

    const points = dataset.map((item, index) => {
      const x = padL + (index / Math.max(dataset.length - 1, 1)) * chartWidth;
      const y = padT + chartHeight - ((item.value - paddedMin) / ((paddedMax - paddedMin) || 1)) * chartHeight;
      return [x, y];
    });

    let path = `M ${points[0][0]},${points[0][1]}`;
    for (let index = 1; index < points.length; index += 1) {
      const prev = points[index - 1];
      const current = points[index];
      const cp1x = prev[0] + (current[0] - prev[0]) * 0.4;
      const cp2x = current[0] - (current[0] - prev[0]) * 0.4;
      path += ` C ${cp1x},${prev[1]} ${cp2x},${current[1]} ${current[0]},${current[1]}`;
    }

    const fill = `${path} L ${points[points.length - 1][0]},${padT + chartHeight} L ${points[0][0]},${padT + chartHeight} Z`;
    dom.chartGrid.innerHTML = gridHtml;
    dom.chartAxes.innerHTML = axesHtml;
    dom.chartArea.innerHTML = `
      <path d="${fill}" fill="url(#${config.gradientId})" opacity="0.8"></path>
      <path d="${path}" fill="none" stroke="${config.color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" id="chartLine"></path>
    `;

    const line = document.getElementById('chartLine');
    if (line && line.getTotalLength) {
      const lineLength = line.getTotalLength();
      line.style.strokeDasharray = lineLength;
      line.style.strokeDashoffset = lineLength;
      line.style.transition = 'none';
      window.requestAnimationFrame(() => {
        line.style.transition = 'stroke-dashoffset 0.8s ease';
        line.style.strokeDashoffset = '0';
      });
    }

    state.chartMeta = {
      padL,
      padT,
      chartWidth,
      chartHeight,
      points,
      dataset,
      param: state.currentParam,
      color: config.color
    };

    renderStatPanel(state.currentParam, dataset);
  }

  function handleChartHover(event) {
    if (!state.chartMeta) return;

    const rect = dom.mainChart.getBoundingClientRect();
    const svgWidth = dom.mainChart.viewBox.baseVal.width;
    const scaleX = svgWidth / rect.width;
    const mouseX = (event.clientX - rect.left) * scaleX;

    if (mouseX < state.chartMeta.padL || mouseX > state.chartMeta.padL + state.chartMeta.chartWidth) {
      hideTooltip();
      return;
    }

    const relativeX = mouseX - state.chartMeta.padL;
    const index = Math.round((relativeX / state.chartMeta.chartWidth) * (state.chartMeta.points.length - 1));
    const safeIndex = Math.max(0, Math.min(state.chartMeta.points.length - 1, index));
    const point = state.chartMeta.points[safeIndex];
    const dataPoint = state.chartMeta.dataset[safeIndex];

    dom.chartHoverGroup.style.display = '';
    dom.hoverLine.setAttribute('x1', point[0]);
    dom.hoverLine.setAttribute('y1', state.chartMeta.padT);
    dom.hoverLine.setAttribute('x2', point[0]);
    dom.hoverLine.setAttribute('y2', state.chartMeta.padT + state.chartMeta.chartHeight);
    dom.hoverDot.setAttribute('cx', point[0]);
    dom.hoverDot.setAttribute('cy', point[1]);
    dom.hoverDot.setAttribute('stroke', state.chartMeta.color);

    dom.ttTime.textContent = formatDateTime(dataPoint.time);
    dom.ttVal.textContent = `${formatValue(state.chartMeta.param, dataPoint.value)} ${PARAM_CONFIG[state.chartMeta.param].unit}`;
    dom.ttVal.style.color = state.chartMeta.color;

    const tooltipX = event.clientX - rect.left + 12;
    const tooltipY = event.clientY - rect.top - 40;
    dom.chartTooltip.style.left = `${Math.min(tooltipX, rect.width - 160)}px`;
    dom.chartTooltip.style.top = `${Math.max(0, tooltipY)}px`;
    dom.chartTooltip.style.display = 'block';
  }

  function hideTooltip() {
    dom.chartTooltip.style.display = 'none';
    dom.chartHoverGroup.style.display = 'none';
  }

  pond.drawSparkline = drawSparkline;
  pond.renderSparklines = renderSparklines;
  pond.renderStatPanel = renderStatPanel;
  pond.renderChart = renderChart;
  pond.handleChartHover = handleChartHover;
  pond.hideTooltip = hideTooltip;
})(window);
