import "@testing-library/jest-dom/vitest"

// jsdom no implementa <dialog>: el gestor usa showModal()/close() en los
// diálogos de confirmación, así que se añade un doble mínimo para las
// pruebas de aceptación. En entorno Node este bloque no se ejecuta.
if (typeof window !== "undefined" && typeof HTMLDialogElement !== "undefined") {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true
    }
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false
      this.dispatchEvent(new Event("close"))
    }
  }
}
