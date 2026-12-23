/**
 * Renders storm-report evidence rows in the Forecast Grade report table.
 * This component owns table presentation and derived display values; report loading, filtering, and grading remain separate responsibilities.
 */
import React, { useMemo } from 'react';
import type { StormReport } from '../../types/stormReports';
import { relevantReportTypes, type ProductKind } from '../../utils/verificationV2';

interface ReportTableProps {
  reports: StormReport[];
  product: ProductKind;
  selectedId: string | null;
  onSelect: (report: StormReport | null) => void;
  open?: boolean;
  onToggle?: () => void;
}

/**
 * Selectable report table — the keyboard/screen-reader equivalent of map
 * highlights. The map stays primary; selecting a row here emphasizes the same
 * report on the map and vice versa.
 */
const ReportTable: React.FC<ReportTableProps> = ({ reports, product, selectedId, onSelect, open, onToggle }) => {
  const types = relevantReportTypes(product);
  const filtered = useMemo(
    () => reports.filter((report) => types.includes(report.type as never)),
    [reports, types]
  );

  return (
    <details className="fg-section" open={open}>
      <summary onClick={onToggle ? (event) => { event.preventDefault(); onToggle(); } : undefined}>
        <span>Storm reports</span>
        <span className="text-sm text-slate-500">{filtered.length}</span>
      </summary>
      <div className="fg-section-body">
        {filtered.length === 0 ? (
          <p className="text-sm text-slate-500">No {product} reports for this run.</p>
        ) : (
          <table className="w-full text-sm" aria-label={`${product} storm reports`}>
            <thead>
              <tr className="text-left text-xs uppercase text-slate-500">
                <th scope="col" className="py-1">Type</th>
                <th scope="col" className="py-1">Location</th>
                <th scope="col" className="py-1">Mag</th>
                <th scope="col" className="py-1">Time</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((report) => {
                const selected = report.id === selectedId;
                return (
                  <tr
                    key={report.id}
                    data-selected={selected}
                    className="fg-report-row border-t border-slate-200/30"
                    onClick={() => onSelect(selected ? null : report)}
                  >
                    <td className="py-1.5">
                      <button
                        type="button"
                        className="fg-row-toggle capitalize"
                        aria-pressed={selected}
                        aria-label={`${report.type}, ${report.location}, ${report.state}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelect(selected ? null : report);
                        }}
                      >
                        {report.type}
                      </button>
                    </td>
                    <td className="py-1.5">
                      {report.location}, {report.state}
                    </td>
                    <td className="py-1.5 tabular-nums">{report.magnitude || '—'}</td>
                    <td className="py-1.5 tabular-nums">{report.time}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </details>
  );
};

export default ReportTable;
