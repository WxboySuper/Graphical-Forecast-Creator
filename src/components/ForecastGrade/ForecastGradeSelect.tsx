/**
 * Forecast Grade selection control. It renders a native accessible select
 * control and reports the chosen option through the parent callback.
 */
import React from 'react';

export interface ForecastGradeSelectOption {
  value: string;
  label: string;
}

export interface ForecastGradeSelectProps {
  value: string;
  options: ForecastGradeSelectOption[];
  ariaLabel: string;
  onChange: (value: string) => void;
  className?: string;
}

/** A native, keyboard-accessible select control used by the verification workbench. */
const ForecastGradeSelect: React.FC<ForecastGradeSelectProps> = ({
  value,
  options,
  ariaLabel,
  onChange,
  className = '',
}) => (
  <select
    aria-label={ariaLabel}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    className={`fg-select-native fg-touch rounded-md px-3 py-1.5 text-sm ${className}`.trim()}
  >
    {options.map((option) => (
      <option key={option.value} value={option.value}>
        {option.label}
      </option>
    ))}
  </select>
);

export default ForecastGradeSelect;
