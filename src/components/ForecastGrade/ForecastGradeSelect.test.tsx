/**
 * ForecastGradeSelect tests. Verify native select semantics, accessible name,
 * option rendering, and controlled change callbacks.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ForecastGradeSelect from './ForecastGradeSelect';

describe('ForecastGradeSelect', () => {
  const options = [
    { value: 'package', label: 'Package' },
    { value: 'tornado', label: 'Tornado' },
    { value: 'wind', label: 'Wind' },
    { value: 'hail', label: 'Hail' },
  ];

  it('renders a native select with accessible name and options', () => {
    render(
      <ForecastGradeSelect
        value="package"
        options={options}
        ariaLabel="Filter trend by hazard"
        onChange={() => undefined}
      />,
    );

    const select = screen.getByRole('combobox', { name: /filter trend by hazard/i });
    expect(select.tagName).toBe('SELECT');
    expect(select).toHaveValue('package');
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  it('notifies onChange when the selected option changes and keeps focus on the select', async () => {
    const user = userEvent.setup();
    const handleChange = jest.fn();

    render(
      <ForecastGradeSelect
        value="package"
        options={options}
        ariaLabel="Filter trend by hazard"
        onChange={handleChange}
      />,
    );

    const select = screen.getByRole('combobox', { name: /filter trend by hazard/i });
    await user.selectOptions(select, 'wind');

    expect(handleChange).toHaveBeenCalledTimes(1);
    expect(handleChange).toHaveBeenCalledWith('wind');
    expect(select).toHaveFocus();
  });
});
