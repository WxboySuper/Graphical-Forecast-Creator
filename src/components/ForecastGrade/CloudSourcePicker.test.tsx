/**
 * Cloud-source picker tests. The Grade picker lists only Severe, Custom, and legacy cloud packages
 * so a Winter copy can never be chosen where a Severe payload is expected.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import CloudSourcePicker from './CloudSourcePicker';
import type { CloudCycleMetadata } from '../../types/cloudCycles';

const mockUseCloudCycles = jest.fn();
const mockAddToast = jest.fn();

jest.mock('../../hooks/useCloudCycles', () => ({
  useCloudCycles: () => mockUseCloudCycles(),
}));

jest.mock('../Layout/AppLayout', () => ({
  useAppLayout: () => ({ addToast: mockAddToast }),
}));

const baseCycle: Omit<CloudCycleMetadata, 'id' | 'label'> = {
  userId: 'user-1',
  cycleDate: '2026-04-28',
  createdAt: '',
  updatedAt: '',
  forecastDays: 1,
  totalOutlooks: 1,
  totalFeatures: 1,
  isReadOnly: false,
};

const cycles: CloudCycleMetadata[] = [
  { ...baseCycle, id: 'severe-1', label: 'Severe Package', workspaceId: 'severe' },
  { ...baseCycle, id: 'custom-1', label: 'Custom Package', workspaceId: 'custom' },
  { ...baseCycle, id: 'legacy-1', label: 'Legacy Package' },
  { ...baseCycle, id: 'winter-1', label: 'Winter Package', workspaceId: 'winter' },
];

const optionLabels = (): string[] =>
  screen.getAllByRole('option').map((option) => option.textContent ?? '');

describe('CloudSourcePicker', () => {
  beforeEach(() => {
    mockAddToast.mockClear();
    mockUseCloudCycles.mockReturnValue({ cycles, loading: false, error: null });
  });

  test('lists Severe, Custom, and legacy packages but not Winter copies', () => {
    render(<CloudSourcePicker onLoad={jest.fn()} />);

    expect(optionLabels()).toEqual([
      'Choose a saved package…',
      'Severe Package',
      'Custom Package',
      'Legacy Package',
    ]);
  });

  test('says no Severe or Custom packages exist when only Winter copies are saved', () => {
    mockUseCloudCycles.mockReturnValue({ cycles: [cycles[3]], loading: false, error: null });
    render(<CloudSourcePicker onLoad={jest.fn()} />);

    expect(screen.getByText('No Severe or Custom cloud packages saved yet.')).toBeTruthy();
    expect(screen.queryByText('No cloud packages saved yet.')).toBeNull();
  });

  test('a Winter copy never reaches onLoad', () => {
    const onLoad = jest.fn();
    render(<CloudSourcePicker onLoad={onLoad} />);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'winter-1' } });

    expect(onLoad).not.toHaveBeenCalled();
  });

  test('a Severe package still loads', () => {
    const onLoad = jest.fn();
    render(<CloudSourcePicker onLoad={onLoad} />);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'severe-1' } });

    expect(onLoad).toHaveBeenCalledWith('severe-1', 'Severe Package');
  });
});
