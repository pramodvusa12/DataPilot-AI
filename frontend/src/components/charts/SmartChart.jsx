import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';

const PALETTE = ['#102A56', '#2563EB', '#006780', '#732EE4', '#16A34A', '#F59E0B', '#DC2626'];

export default function SmartChart({
  chartType = 'bar',
  data = [],
  xKey = 'name',
  yKey = 'value',
  secondaryKey = null,
  height = 280,
}) {
  if (!Array.isArray(data) || data.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center bg-surface rounded border border-outline-variant text-body-sm text-on-surface-variant">
        No chart data available for this selection.
      </div>
    );
  }

  const normalizedType = (chartType || 'bar').toLowerCase();

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        {normalizedType === 'line' ? (
          <LineChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#44474F' }} />
            <YAxis tick={{ fontSize: 11, fill: '#44474F' }} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                borderColor: '#E2E8F0',
                borderRadius: '8px',
                fontSize: '12px',
              }}
            />
            <Legend />
            <Line
              type="monotone"
              dataKey={yKey}
              stroke="#2563EB"
              strokeWidth={2.5}
              dot={{ r: 3.5, fill: '#102A56' }}
              activeDot={{ r: 5 }}
            />
            {secondaryKey && (
              <Line
                type="monotone"
                dataKey={secondaryKey}
                stroke="#006780"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            )}
          </LineChart>
        ) : normalizedType === 'area' ? (
          <AreaChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
            <defs>
              <linearGradient id="dpAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#44474F' }} />
            <YAxis tick={{ fontSize: 11, fill: '#44474F' }} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                borderColor: '#E2E8F0',
                borderRadius: '8px',
                fontSize: '12px',
              }}
            />
            <Legend />
            <Area
              type="monotone"
              dataKey={yKey}
              stroke="#2563EB"
              strokeWidth={2.5}
              fill="url(#dpAreaGrad)"
            />
          </AreaChart>
        ) : normalizedType === 'pie' ? (
          <PieChart>
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                borderColor: '#E2E8F0',
                borderRadius: '8px',
                fontSize: '12px',
              }}
            />
            <Legend />
            <Pie
              data={data}
              dataKey={yKey}
              nameKey={xKey}
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={92}
              paddingAngle={2}
            >
              {data.map((_, idx) => (
                <Cell key={`cell-${idx}`} fill={PALETTE[idx % PALETTE.length]} />
              ))}
            </Pie>
          </PieChart>
        ) : normalizedType === 'scatter' ? (
          <ScatterChart margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis dataKey={xKey} name={xKey} type="number" tick={{ fontSize: 11, fill: '#44474F' }} />
            <YAxis dataKey={yKey} name={yKey} type="number" tick={{ fontSize: 11, fill: '#44474F' }} />
            <Tooltip cursor={{ strokeDasharray: '3 3' }} />
            <Scatter name={`${xKey} vs ${yKey}`} data={data} fill="#2563EB" />
          </ScatterChart>
        ) : (
          <BarChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#44474F' }} />
            <YAxis tick={{ fontSize: 11, fill: '#44474F' }} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                borderColor: '#E2E8F0',
                borderRadius: '8px',
                fontSize: '12px',
              }}
            />
            <Legend />
            <Bar dataKey={yKey} fill="#2563EB" radius={[4, 4, 0, 0]} />
            {secondaryKey && <Bar dataKey={secondaryKey} fill="#006780" radius={[4, 4, 0, 0]} />}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
