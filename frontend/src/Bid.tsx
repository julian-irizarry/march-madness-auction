import React, { useState, useEffect, useRef } from "react";

/** After the price moves, BID waits this long, so a click aimed at the old price can't land on the new one. */
const HOLD_MS = 700;

interface BidProps {
  currentHighestBid: number;
  team: string;
  balance: number;
  disabled?: boolean;
  /** Why bidding is off, shown on the button. */
  disabledLabel?: string;
  /** Sends the bid; resolves to a message when it was refused. */
  onBid: (amount: number) => Promise<string | null>;
}

function Bid(props: BidProps) {
  const [bid, setBid] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [held, setHeld] = useState(false);
  // Whether the amount is the user's own, kept while it still beats the high bid.
  const typed = useRef(false);
  // The high bid last seen, so only a real change holds BID (not a re-run of the effect).
  const seen = useRef(props.currentHighestBid);
  const minimumBid = props.currentHighestBid + 1;
  const auctionDisabled = Boolean(props.disabled);
  const insufficientBalance = !auctionDisabled && props.balance < minimumBid;
  const parsedBid = parseInt(bid, 10);
  const hasBidValue = !Number.isNaN(parsedBid);
  const effectiveBid = hasBidValue ? parsedBid : minimumBid;

  useEffect(() => {
    const high = props.currentHighestBid;
    setBid((current) => {
      const mine = parseInt(current, 10);
      if (typed.current && mine > high) return current;
      typed.current = false;
      return Math.max(0, high + 1).toString();
    });
    setError("");
    if (seen.current === high) return;
    seen.current = high;
    setHeld(true);
    const t = setTimeout(() => setHeld(false), HOLD_MS);
    return () => clearTimeout(t);
  }, [props.currentHighestBid]);

  const formatCurrency = (value: number) =>
    `$${Math.max(0, Math.round(value)).toLocaleString()}`;

  const handleBidChange = (value: string) => {
    typed.current = true;
    if (value === "") {
      setBid("");
      return;
    }

    const nextValue = value.replace(/[^\d]/g, "");
    setBid(nextValue);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting || auctionDisabled || held) return;

    const bidNumber = parseInt(bid, 10);
    if (isNaN(bidNumber)) {
      setError("Enter a whole number of dollars.");
      return;
    }
    if (bidNumber <= props.currentHighestBid) {
      setError(`Bid more than $${props.currentHighestBid}.`);
      return;
    }
    if (bidNumber > props.balance) {
      setError(`You only have $${props.balance}.`);
      return;
    }

    setIsSubmitting(true);
    setError((await props.onBid(bidNumber)) ?? "");
    setIsSubmitting(false);
  };

  return (
    <form
      className={`bid-panel-controls${held ? " is-raised" : ""}`}
      onSubmit={handleSubmit}
    >
      <div className="bid-panel-controls__mainline">
        <button
          type="submit"
          className="bid-panel-controls__submit"
          disabled={
            held || isSubmitting || auctionDisabled || insufficientBalance
          }
        >
          {isSubmitting
            ? "Submitting..."
            : auctionDisabled
              ? props.disabledLabel || "Awaiting team"
              : insufficientBalance
                ? "Insufficient funds"
                : `Bid ${formatCurrency(effectiveBid || minimumBid)}`}
        </button>
        <div className="bid-panel-controls__entry">
          <label className="bid-panel-controls__field">
            <span className="bid-panel-controls__currency">$</span>
            <input
              type="text"
              inputMode="numeric"
              value={bid}
              onChange={(e) => handleBidChange(e.target.value)}
              placeholder="Enter bid"
              className="bid-panel-controls__input"
              disabled={isSubmitting || auctionDisabled || insufficientBalance}
              aria-label={`Bid amount for ${props.team}`}
            />
          </label>
        </div>
      </div>

      <div className="bid-panel-controls__footer">
        <span
          className="bid-panel-controls__helper"
          role={error ? "alert" : undefined}
        >
          {error
            ? error
            : held && !auctionDisabled
              ? `New high bid ${formatCurrency(props.currentHighestBid)}`
              : auctionDisabled
                ? "Waiting for the next team"
                : insufficientBalance
                  ? `Need ${formatCurrency(minimumBid)} to enter`
                  : `Minimum ${formatCurrency(minimumBid)}`}
        </span>
      </div>
    </form>
  );
}

export default Bid;
