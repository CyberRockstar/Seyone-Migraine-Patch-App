# Seyone-Migraine-Patch-App
Migraine Patch Monitor
A browser-based engineering dashboard for monitoring and testing a migraine patch. It can run with a built-in simulator or connect to real hardware through Web Bluetooth.

Main features

Live monitor
Displays the patch state: Idle, Checking airflow, Cooling, Cooling down, or Fault.
Shows spreader temperature, cooling request percentage, fan status, battery voltage, current, vibration, charging, and USB interlock.
Plots four temperature measurements over selectable time windows.
Displays recent session events.

Test history
Records test runs with mould revision, carrier film, and test conditions.
Saves readings locally in the browser.
Compares two saved runs.
Exports run readings and events as CSV files.

Diagnostics
Configures Simulator or Bluetooth as the data source.
Shows connection, device, and telemetry status.
Allows simulator fault injection.
Displays saved fault history.

Data sources
Simulator: Generates realistic temperature and hardware telemetry.
Bluetooth: Receives firmware JSON telemetry through Web Bluetooth.
Bluetooth data is available in browsers supporting Web Bluetooth, usually over localhost or HTTPS.
