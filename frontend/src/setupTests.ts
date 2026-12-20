import "@testing-library/jest-dom/vitest";

// jsdom has no layout, so no scrolling.
Element.prototype.scrollIntoView ??= () => {};
