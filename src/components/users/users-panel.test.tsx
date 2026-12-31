import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import es from "../../../messages/es.json";

import { UsersPanel } from "./users-panel";

const addPerson = vi.fn();
const setPersonRole = vi.fn();

vi.mock("@/lib/users/actions", () => ({
  addPerson: (...args: unknown[]) => addPerson(...args),
  setPersonRole: (...args: unknown[]) => setPersonRole(...args),
  setPersonActive: vi.fn(),
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/users",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

const OWN_ID = "3f1c1f0e-1111-4a5b-8c9d-000000000001";
const LUIS_ID = "3f1c1f0e-1111-4a5b-8c9d-000000000002";

const people = [
  {
    id: OWN_ID,
    fullName: "Rosa Quispe",
    email: "rosa@tienda.bo",
    role: "admin" as const,
    active: true,
  },
  {
    id: LUIS_ID,
    fullName: "Luis Condori",
    email: "luis@tienda.bo",
    role: "helper" as const,
    active: true,
  },
];

/** The role picker inside the open sheet. */
const roleRadio = (dialog: HTMLElement, name: string) =>
  within(within(dialog).getByRole("group", { name: "Rol" })).getByRole(
    "radio",
    { name },
  );

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

describe("UsersPanel", () => {
  it("a failed add or role change shows its error and keeps what was typed or picked", async () => {
    addPerson.mockResolvedValue({ status: "error" });
    setPersonRole.mockResolvedValue({ status: "error" });
    render(
      <NextIntlClientProvider locale="es" messages={es}>
        <UsersPanel people={people} ownId={OWN_ID} locale="es" />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Agregar persona" }));
    const form = screen.getByRole("dialog", { name: "Agregar persona" });
    const email = within(form).getByLabelText("Correo de Google");
    fireEvent.change(email, { target: { value: "julia@tienda.bo" } });
    fireEvent.click(roleRadio(form, "Administrador"));
    fireEvent.click(within(form).getByRole("button", { name: "Agregar" }));

    expect(
      await screen.findByText("No pudimos agregar a la persona"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No se guardó nada. Intenta otra vez."),
    ).toBeInTheDocument();
    expect(addPerson).toHaveBeenCalledWith(
      expect.objectContaining({ email: "julia@tienda.bo", role: "admin" }),
      "es",
    );
    expect(within(form).getByLabelText("Correo de Google")).toHaveValue(
      "julia@tienda.bo",
    );
    expect(roleRadio(form, "Administrador")).toBeChecked();
    fireEvent.click(within(form).getByRole("button", { name: "Cerrar" }));

    const row = screen
      .getAllByRole("listitem")
      .find((item) => item.textContent?.includes("luis@tienda.bo"))!;
    fireEvent.click(within(row).getByRole("button"));
    const sheet = screen.getByRole("dialog", { name: "Cuenta" });
    fireEvent.click(roleRadio(sheet, "Administrador"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Guardar rol" }));

    expect(
      await screen.findByText("No se guardó el cambio"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("La cuenta sigue igual. Intenta otra vez."),
    ).toBeInTheDocument();
    expect(setPersonRole).toHaveBeenCalledWith(
      { personId: LUIS_ID, role: "admin" },
      "es",
    );
    expect(roleRadio(sheet, "Administrador")).toBeChecked();
  });

  // #129: with no connection the request itself fails.
  it("an add or role change whose request fails keeps what was typed or picked and says to try again", async () => {
    addPerson.mockRejectedValue(new Error("Failed to fetch"));
    setPersonRole.mockRejectedValue(new Error("Failed to fetch"));
    render(
      <NextIntlClientProvider locale="es" messages={es}>
        <UsersPanel people={people} ownId={OWN_ID} locale="es" />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Agregar persona" }));
    const form = screen.getByRole("dialog", { name: "Agregar persona" });
    const email = within(form).getByLabelText("Correo de Google");
    fireEvent.change(email, { target: { value: "julia@tienda.bo" } });
    fireEvent.click(roleRadio(form, "Administrador"));
    fireEvent.click(within(form).getByRole("button", { name: "Agregar" }));

    expect(
      await screen.findByText("No pudimos agregar a la persona"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No se guardó nada. Intenta otra vez."),
    ).toBeInTheDocument();
    expect(within(form).getByLabelText("Correo de Google")).toHaveValue(
      "julia@tienda.bo",
    );
    expect(roleRadio(form, "Administrador")).toBeChecked();
    fireEvent.click(within(form).getByRole("button", { name: "Cerrar" }));

    const row = screen
      .getAllByRole("listitem")
      .find((item) => item.textContent?.includes("luis@tienda.bo"))!;
    fireEvent.click(within(row).getByRole("button"));
    const sheet = screen.getByRole("dialog", { name: "Cuenta" });
    fireEvent.click(roleRadio(sheet, "Administrador"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Guardar rol" }));

    expect(
      await screen.findByText("No se guardó el cambio"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("La cuenta sigue igual. Intenta otra vez."),
    ).toBeInTheDocument();
    expect(roleRadio(sheet, "Administrador")).toBeChecked();
  });
});
