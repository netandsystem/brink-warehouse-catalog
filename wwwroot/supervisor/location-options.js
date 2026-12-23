// Modifica las listas para ajustar las opciones disponibles en cada campo.
const locationOptions = {
  aisle: Array.from({ length: 50 }, (_, index) => String(index + 1)),
  bin: Array.from({ length: 50 }, (_, index) => String(index + 1)),
  level: Array.from({ length: 50 }, (_, index) => String(index + 1))
};
