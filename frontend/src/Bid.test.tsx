import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";

import Bid from "./Bid";

function show(high: number) {
  const onBid = vi.fn(async () => null);
  const view = render(
    <Bid currentHighestBid={high} team="Duke" balance={100} onBid={onBid} />,
  );
  const rerender = (next: number) =>
    view.rerender(
      <Bid currentHighestBid={next} team="Duke" balance={100} onBid={onBid} />,
    );
  return { onBid, rerender };
}

const input = () => screen.getByLabelText(/bid amount/i) as HTMLInputElement;
const button = () => screen.getByRole("button", { name: /bid \$/i });

afterEach(() => vi.useRealTimers());

test("an amount you typed survives a raise it still beats", () => {
  const { rerender } = show(5);
  expect(input().value).toBe("6");
  fireEvent.change(input(), { target: { value: "20" } });
  rerender(10);
  expect(input().value).toBe("20");
  rerender(25);
  expect(input().value).toBe("26");
});

test("BID rests for a moment after the price moves", async () => {
  vi.useFakeTimers();
  const { onBid, rerender } = show(5);
  expect(button()).toBeEnabled();
  rerender(12);
  expect(button()).toBeDisabled();
  expect(screen.getByText(/new high bid \$12/i)).toBeInTheDocument();
  fireEvent.submit(button().closest("form")!);
  expect(onBid).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(700));
  expect(button()).toBeEnabled();
  expect(button()).toHaveTextContent("Bid $13");
});
