import React, { useState, useEffect } from "react";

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
  const minimumBid = props.currentHighestBid + 1;
  const auctionDisabled = Boolean(props.disabled);
  const insufficientBalance = !auctionDisabled && props.balance < minimumBid;
  const parsedBid = parseInt(bid, 10);
  const hasBidValue = !Number.isNaN(parsedBid);
  const effectiveBid = hasBidValue ? parsedBid : minimumBid;
  const quickRaiseOptions = [1, 5, 10];

  useEffect(() => {
    setBid(Math.max(0, props.currentHighestBid + 1).toString());
    setError("");
  }, [props.currentHighestBid]);

  const formatCurrency = (value: number) =>
    `$${Math.max(0, Math.round(value)).toLocaleString()}`;

  const handleBidChange = (value: string) => {
    if (value === "") {
      setBid("");
      return;
    }

    const nextValue = value.replace(/[^\d]/g, "");
    setBid(nextValue);
  };

  const handleQuickRaise = (amount: number) => {
    const startingPoint = hasBidValue ? parsedBid : props.currentHighestBid;
    const nextBid = Math.min(
      props.balance,
      Math.max(props.currentHighestBid + 1, startingPoint + amount),
    );
    setBid(nextBid.toString());
  };

  const handleMaxBid = () => {
    setBid(Math.max(0, props.balance).toString());
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting || auctionDisabled) return;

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
    <form className="bid-panel-controls" onSubmit={handleSubmit}>
      <div className="bid-panel-controls__steps">
        {quickRaiseOptions.map((amount) => {
          const isDisabled =
            props.balance < props.currentHighestBid + 1 ||
            Math.max(props.currentHighestBid + 1, effectiveBid + amount) >
              props.balance;

          return (
            <button
              key={amount}
              type="button"
              className="bid-panel-controls__step"
              onClick={() => handleQuickRaise(amount)}
              disabled={
                isSubmitting ||
                auctionDisabled ||
                insufficientBalance ||
                isDisabled
              }
            >
              +${amount}
            </button>
          );
        })}

        <button
          type="button"
          className="bid-panel-controls__step bid-panel-controls__step--max"
          onClick={handleMaxBid}
          disabled={isSubmitting || auctionDisabled || insufficientBalance}
        >
          Max
        </button>
      </div>

      <div className="bid-panel-controls__mainline">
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

        <button
          type="submit"
          className="bid-panel-controls__submit"
          disabled={isSubmitting || auctionDisabled || insufficientBalance}
        >
          {isSubmitting
            ? "Submitting..."
            : auctionDisabled
              ? props.disabledLabel || "Awaiting team"
              : insufficientBalance
                ? "Insufficient funds"
                : `Bid ${formatCurrency(effectiveBid || minimumBid)}`}
        </button>
      </div>

      <div className="bid-panel-controls__footer">
        <span
          className="bid-panel-controls__helper"
          role={error ? "alert" : undefined}
        >
          {error
            ? error
            : auctionDisabled
              ? "Waiting for the next team"
              : insufficientBalance
                ? `Need ${formatCurrency(minimumBid)} to enter`
                : `Minimum ${formatCurrency(minimumBid)}`}
        </span>

        <span className="bid-panel-controls__balance">
          <span className="bid-panel-controls__balance-label">Balance:</span>
          <strong className="bid-panel-controls__balance-value">
            {formatCurrency(props.balance)}
          </strong>
        </span>
      </div>
    </form>
  );
}

export default Bid;
