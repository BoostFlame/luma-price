import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import { clearReturn, leaveForProduct } from "@/lib/catalog/list-view";

import en from "../../../messages/en.json";

import { BackToList } from "./back-to-list";

const router = { push: vi.fn(), back: vi.fn() };

vi.mock("@/i18n/navigation", () => ({ useRouter: () => router }));

function tapBack() {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <BackToList />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
}

afterEach(() => {
  cleanup();
  clearReturn();
  vi.clearAllMocks();
});

describe("BackToList", () => {
  it("goes back in history when the list was left in this language", () => {
    leaveForProduct(300, "en");
    tapBack();

    expect(router.back).toHaveBeenCalledOnce();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("opens the list in this language when it was left in another one", () => {
    leaveForProduct(300, "es");
    tapBack();

    expect(router.push).toHaveBeenCalledWith("/");
    expect(router.back).not.toHaveBeenCalled();
  });

  it("opens the list when the product was opened directly", () => {
    tapBack();

    expect(router.push).toHaveBeenCalledWith("/");
    expect(router.back).not.toHaveBeenCalled();
  });
});
