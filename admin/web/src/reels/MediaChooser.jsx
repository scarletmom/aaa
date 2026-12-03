import { Check, Clapperboard, Play } from "lucide-react";
import { viewableImage } from "../lib/reels.js";

export const mediaLabel = (item, index) => `${index + 1} · ${item.type === "video" ? "Video" : "Image"}`;

// Picks one item of a post that has several videos or images.
export default function MediaChooser({ items, selected, onSelect, label = "Post media", disabled = false }) {
  if (items.length < 2) return null;
  return (
    <div className="thumb-chooser media-chooser" role="radiogroup" aria-label={label}>
      {items.map((item, index) => {
        const isSelected = index === selected;
        const preview = item.thumbnail || (item.type === "image" ? item.url : "");
        return (
          <button
            key={`${index}:${item.url}`}
            type="button"
            role="radio"
            aria-checked={isSelected}
            className={`thumb-choice${isSelected ? " is-selected" : ""}`}
            onClick={() => onSelect(index)}
            disabled={disabled}
            title={mediaLabel(item, index)}
          >
            {preview ? (
              <img src={viewableImage(preview)} alt="" loading="lazy" />
            ) : (
              <span className="media-choice-empty">
                <Clapperboard size={18} strokeWidth={1.5} />
              </span>
            )}
            {item.type === "video" && (
              <span className="media-choice-play">
                <Play size={10} strokeWidth={2.5} />
              </span>
            )}
            {isSelected && (
              <span className="thumb-choice-check">
                <Check size={12} strokeWidth={2.5} />
              </span>
            )}
            <span className="thumb-choice-label">{mediaLabel(item, index)}</span>
          </button>
        );
      })}
    </div>
  );
}
