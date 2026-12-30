import { fireEvent, render, screen } from '@testing-library/react';
import { createExampleDoc } from '../../core/winterModel';
import { AreasPanel } from './AreasPanel';

const renderPanel = (
  doc: ReturnType<typeof createExampleDoc>,
  overrides: Partial<React.ComponentProps<typeof AreasPanel>> = {},
) => render(
  <AreasPanel
    doc={doc}
    layout="sidebar"
    tool="select"
    selectedAreaId={null}
    onSelectArea={jest.fn()}
    onSetTool={jest.fn()}
    onDeleteSelected={jest.fn()}
    onUpdateAreaCategory={jest.fn()}
    onUpdateAreaThreshold={jest.fn()}
    {...overrides}
  />,
);

describe('AreasPanel', () => {
  it('keeps the window heading count to areas in that window and labels unlinked areas', () => {
    const doc = createExampleDoc();
    const first = doc.areas[0];
    doc.areas = [first, { ...first, id: 'unlinked', windowId: null }];
    renderPanel(doc);
    expect(screen.getByRole('heading', { name: 'Areas in Thursday night (1)' })).toBeInTheDocument();
    expect(screen.getAllByText(/any window/)).toHaveLength(1);
  });

  it('keeps the draw prompt when a window has only unlinked areas', () => {
    const doc = createExampleDoc();
    doc.areas = [{ ...doc.areas[0], id: 'unlinked', windowId: null }];
    renderPanel(doc);
    expect(screen.getByRole('heading', { name: 'Areas in Thursday night (0)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Draw an area/ })).toBeInTheDocument();
    expect(screen.getAllByText(/any window/)).toHaveLength(1);
  });

  it('edits a probability percent for a selected area on a probabilistic layer', () => {
    const onUpdateAreaThreshold = jest.fn();
    const doc = createExampleDoc();
    doc.areas = doc.areas.map((area) => (area.id === 'p8' ? { ...area, threshold: 65 } : area));
    const { rerender } = renderPanel(doc, { selectedAreaId: 'p8', onUpdateAreaThreshold });
    const input = screen.getByLabelText(/Probability/);
    expect(input).toHaveValue(65);
    fireEvent.change(input, { target: { value: '30' } });
    expect(onUpdateAreaThreshold).toHaveBeenCalledWith('p8', 30);
    rerender(
      <AreasPanel
        doc={doc}
        layout="sidebar"
        tool="select"
        selectedAreaId="p8"
        onSelectArea={jest.fn()}
        onSetTool={jest.fn()}
        onDeleteSelected={jest.fn()}
        onUpdateAreaCategory={jest.fn()}
        onUpdateAreaThreshold={onUpdateAreaThreshold}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Probability/), { target: { value: '' } });
    expect(onUpdateAreaThreshold).toHaveBeenLastCalledWith('p8', null);
  });

  it('omits the probability input for a categorical area', () => {
    renderPanel(createExampleDoc(), { selectedAreaId: 'p1' });
    expect(screen.queryByLabelText(/Probability/)).not.toBeInTheDocument();
  });
});
