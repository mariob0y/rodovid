declare module 'd3-flextree' {
  import type { HierarchyPointNode } from 'd3-hierarchy';
  export interface FlextreeLayout<T> {
    (root: HierarchyPointNode<T>): HierarchyPointNode<T>;
    hierarchy(data: T, children: (d: T) => T[]): HierarchyPointNode<T>;
  }
  export function flextree<T>(options: {
    nodeSize: (node: HierarchyPointNode<T>) => [number, number];
    spacing: (a: HierarchyPointNode<T>, b: HierarchyPointNode<T>) => number;
  }): FlextreeLayout<T>;
}
