/**
 * Renders a share card node to a PNG and starts a download. The node is already at export size
 * and static, so this never waits for an animation. Only the card's own images are awaited.
 */
import html2canvas from 'html2canvas';

const waitForImages = async (node: HTMLElement): Promise<void> => {
  const images = Array.from(node.querySelectorAll('img'));
  await Promise.all(
    images.map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          })
    )
  );
};

/** Captures the node at its own size and downloads it as `filename`. */
export const exportShareCardPng = async (node: HTMLElement, filename: string): Promise<void> => {
  await waitForImages(node);
  const canvas = await html2canvas(node, {
    backgroundColor: null,
    scale: 1,
    logging: false,
    width: node.offsetWidth,
    height: node.offsetHeight,
    windowWidth: node.offsetWidth,
    windowHeight: node.offsetHeight,
  });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Canvas produced no PNG');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
