# Instrucciones del repositorio

Para cambios de interfaz, consulta la [guía visual](docs/guia-visual.md). Usa Tailwind CSS como opción principal, reutiliza los tokens y componentes del proyecto y verifica el resultado en móvil y escritorio, en claro y oscuro.

Ejecuta las reglas puras en pruebas unitarias sin navegador ni base de datos. Usa Testcontainers para verificar comportamiento que requiere SQL Server, como migraciones, consultas, transacciones y concurrencia. Reserva Playwright para flujos completos o comportamiento que requiere el navegador, incluida la importación y reversión de 10.000 productos.
