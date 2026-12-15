// React 18 treats key as a JSX attribute and passes nested elements as children.
// Keep those distinct from the component's declared application props.
declare namespace JSX {
  interface IntrinsicAttributes {
    key?: string | number | null;
  }
  interface ElementChildrenAttribute {
    children: {};
  }
  // Helmet is a class component. Its public props live in the package's
  // declaration, while the storefront itself uses the React JS runtime.
  type LibraryManagedAttributes<C, P> = C extends typeof import('react-helmet-async').Helmet
    ? import('react-helmet-async').HelmetProps & { children?: import('react').ReactNode }
    : P;
}

// Network Information is optional. Only use the part supported by the hero.
interface Navigator {
  readonly connection?: EventTarget & { readonly saveData?: boolean };
}
