import { render, screen } from '@testing-library/react';
import { createExampleDoc } from '../../core/winterModel';
import { AreasPanel } from './AreasPanel';

const renderPanel = (doc: ReturnType<typeof createExampleDoc>) => render(
  <AreasPanel
    doc={doc}
    tool="select"
    selectedAreaId={null}
    onSelectArea={jest.fn()}
    onSetTool={jest.fn()}
    onDeleteSelected={jest.fn()}
    onUpdateAreaCategory={jest.fn()}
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
});
