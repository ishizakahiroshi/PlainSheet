import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Toast } from "../components/Toast";
import { toastDurationMs } from "../lib/notices";

afterEach(() => {
  cleanup();
});

describe("Toast action and duration", () => {
  it("closes before it runs the action", () => {
    const order: string[] = [];
    render(
      <Toast
        message="3 行を削除しました"
        action={{
          label: "元に戻す",
          run: () => order.push("run"),
        }}
        onClose={() => order.push("onClose")}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect(order).toEqual(["onClose", "run"]);
  });

  it("has no button without an action", () => {
    render(<Toast message="保存しました" />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent("保存しました");
  });

  it("stays 8 seconds with an action and scales with the text without one", () => {
    expect(toastDurationMs("保存しました", true)).toBe(8000);
    expect(toastDurationMs("保存しました", false)).toBe(2000);
    expect(toastDurationMs("a".repeat(50), false)).toBe(5000);
    expect(toastDurationMs("a".repeat(200), false)).toBe(10000);
  });
});
