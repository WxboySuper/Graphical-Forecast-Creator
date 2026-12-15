/**
 * GFC's own brand mark: the lucide `Cloud` in the rounded square from the app's top bar
 * (`BrandSection` in src/components/Layout/NavbarSections.tsx). Reused, not redrawn. The personal
 * thundercloud logo is not used anywhere in this feature.
 */
import { Cloud } from 'lucide-react';

type Props = {
  /** Side of the square in CSS pixels or a CSS length. */
  size?: string;
  /** Icon colour and square border colour. */
  tone?: 'light' | 'dark';
};

/** The top-bar cloud mark in its rounded square. */
const BrandMark = ({ size = '38px', tone = 'dark' }: Props) => (
  <span className={`yiy-brandmark yiy-brandmark-${tone}`} style={{ width: size, height: size }} aria-hidden="true">
    <Cloud className="yiy-brandmark-icon" strokeWidth={2.2} />
  </span>
);

export default BrandMark;
