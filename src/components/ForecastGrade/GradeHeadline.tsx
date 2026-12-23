/**
 * Forecast Grade headline component. It renders the overall grade, label, and
 * score summary supplied by the verification result.
 */
import React from 'react';
import type { PackageGrade, ProductGrade, ProductKind } from '../../utils/verificationV2';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { formatGrade, letterColorClass } from './gradeFormat';

interface GradeHeadlineProps {
  pkg: PackageGrade;
  activeProduct: ProductKind;
  onSelectProduct: (product: ProductKind) => void;
  children?: React.ReactNode;
  className?: string;
}

interface ProductGradeTabProps {
  product: ProductGrade;
  selected: boolean;
}

interface GradeMetaProps {
  pkg: PackageGrade;
}

interface GradeSummaryProps {
  pkg: PackageGrade;
}

interface ProductGradeTabsProps {
  products: ProductGrade[];
  activeProduct: ProductKind;
}

/** Renders one selectable product grade tab. */
const ProductGradeTab: React.FC<ProductGradeTabProps> = ({ product, selected }) => (
  <TabsTrigger
    value={product.product}
    className={`fg-touch gap-1 rounded-lg border px-3 py-1 text-sm shadow-none data-[state=active]:shadow-none ${
      selected
        ? 'border-blue-500 bg-blue-500/10 data-[state=active]:bg-blue-500/10'
        : 'border-slate-300/40 bg-transparent'
    } ${product.applicable ? '' : 'opacity-60'}`}
  >
    <span className="font-medium">{product.label}</span>
    <span className={`font-semibold ${letterColorClass(product.letter)}`}>
      {product.applicable ? `${formatGrade(product.grade)} ${product.letter ?? ''}` : 'Not evaluated'}
    </span>
  </TabsTrigger>
);

/** Renders the package score, letter, formula, and withheld-state metadata. */
const GradeMeta: React.FC<GradeMetaProps> = ({ pkg }) => (
  <div className="flex items-baseline justify-between gap-3">
    <div>
      <div className="fg-grade-eyebrow">Overall Grade</div>
      <div className="flex items-baseline gap-2">
        <span className="fg-grade-value text-5xl font-bold tabular-nums" data-testid="forecast-grade-value">
          {formatGrade(pkg.grade)}
        </span>
        <span className="fg-grade-out-of">/ 100</span>
      </div>
      <div className={`fg-grade-letter ${letterColorClass(pkg.letter)}`}>{pkg.letter ?? '—'} <span>|</span> {pkg.dataQuality}</div>
    </div>
    <div className="text-right text-xs text-slate-500">
      <div>Formula {pkg.formulaVersion}</div>
      {pkg.grade === null && <div className="mt-1 text-amber-600">{pkg.dataQuality === 'Good' ? 'No package grade' : 'Package grade withheld'}</div>}
    </div>
  </div>
);

/** Renders the hazard scores and package-level verification summary. */
const GradeSummary: React.FC<GradeSummaryProps> = ({ pkg }) => (
  <div className="fg-grade-summary">
    <div>
      <strong>Hazard Scores</strong>
      {pkg.products.map((product) => (
        <span key={product.product}>
          <i className={`fg-hazard-dot fg-hazard-dot--${product.product}`} />
          {product.label}
          <b>{product.applicable ? formatGrade(product.grade) : '—'}</b>
        </span>
      ))}
    </div>
    <div>
      <strong>Summary</strong>
      <span>Reports evaluated <b>{pkg.products.reduce((total, product) => (product.applicable ? total + product.reportCount : total), 0)}</b></span>
      <span>DAT survey points <b>{pkg.datEvidence?.tornadoDamagePointCount ?? 0}</b></span>
      <span>Data quality <b>{pkg.dataQuality}</b></span>
      <span>Formula <b>{pkg.formulaVersion}</b></span>
    </div>
  </div>
);

/** Renders the selectable per-product grade tabs. */
const ProductGradeTabs: React.FC<ProductGradeTabsProps> = ({ products, activeProduct }) => (
  <TabsList
    className="mt-3 flex h-auto flex-wrap justify-start gap-2 bg-transparent p-0 text-inherit"
    aria-label="Product grades"
  >
    {products.map((product) => (
      <ProductGradeTab
        key={product.product}
        product={product}
        selected={product.product === activeProduct}
      />
    ))}
  </TabsList>
);

/**
 * Learn-fast headline: the package Forecast Grade (0–100 + letter, one decimal)
 * with a row of per-product grades. Selecting a product emphasizes its geometry
 * on the map and scrolls its breakdown into focus. No coaching prose.
 */
const GradeHeadline: React.FC<GradeHeadlineProps> = ({
  pkg,
  activeProduct,
  onSelectProduct,
  children,
  className,
}) => (
  <Tabs
    value={activeProduct}
    onValueChange={(value) => onSelectProduct(value as ProductKind)}
    className={className}
  >
    <div className="mb-3 rounded-xl border border-slate-300/40 p-4">
      <GradeMeta pkg={pkg} />
      <GradeSummary pkg={pkg} />
      <ProductGradeTabs products={pkg.products} activeProduct={activeProduct} />
    </div>
    {children}
  </Tabs>
);

export default GradeHeadline;
