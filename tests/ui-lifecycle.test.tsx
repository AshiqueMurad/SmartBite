import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/providers/AppProvider", () => ({ useI18n: () => ({ lang: "en" }) }));
vi.mock("framer-motion", () => ({ useReducedMotion: () => false }));

import { NumberPicker } from "../src/components/onboarding/NumberPicker";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "../src/components/ui/carousel";
import { useIsMobile } from "../src/hooks/use-mobile";

afterEach(() => vi.unstubAllGlobals());

describe("UI lifecycle server rendering", () => {
  it.each([
    { value: 30, expected: 30 },
    { value: 5, expected: 20 },
    { value: 99, expected: 60 },
    { value: 30.6, expected: 31 },
  ])("renders the controlled picker value $value as $expected without a browser", ({ value, expected }) => {
    const changed = vi.fn();
    const html = renderToStaticMarkup(<NumberPicker value={value} onChange={changed} min={20} max={60} label="Age" unit="years" />);
    expect(html).toContain(`aria-valuenow="${expected}"`);
    expect(html).toContain(`value="${expected}"`);
    expect(changed).not.toHaveBeenCalled();
  });

  it("renders disabled carousel controls until the browser API is ready", () => {
    const html = renderToStaticMarkup(<Carousel><CarouselContent>
      <CarouselItem>First</CarouselItem><CarouselItem>Second</CarouselItem>
    </CarouselContent><CarouselPrevious /><CarouselNext /></Carousel>);
    const controls = [...html.matchAll(/<button\b[^>]*>/g)].map(match => match[0]);
    expect(controls).toHaveLength(2);
    expect(controls.every(control => control.includes('disabled=""'))).toBe(true);
    expect(html).toContain('aria-roledescription="carousel"');
  });

  it("uses the same desktop snapshot for SSR and hydration without reading browser state", () => {
    const matchMedia = vi.fn(() => ({ matches: true }));
    vi.stubGlobal("window", { matchMedia });
    function MobileStatus() { return <span>{useIsMobile() ? "mobile" : "desktop"}</span>; }
    expect(renderToStaticMarkup(<MobileStatus />)).toBe("<span>desktop</span>");
    expect(matchMedia).not.toHaveBeenCalled();
  });
});
