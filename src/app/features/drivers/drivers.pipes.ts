import { Pipe, PipeTransform } from '@angular/core';
import { DriverVehicle, vehicleColorLabel, vehicleSummary, vehicleTypeLabel } from './drivers.models';

/** `{{ d.vehicle | vehicle }}` — "Toyota Corolla · أبيض". */
@Pipe({ name: 'vehicle', standalone: true })
export class VehiclePipe implements PipeTransform {
  transform(v: DriverVehicle): string {
    return vehicleSummary(v);
  }
}

/** `{{ d.vehicle.color | vehicleColor }}` — "grey" → "رمادي". */
@Pipe({ name: 'vehicleColor', standalone: true })
export class VehicleColorPipe implements PipeTransform {
  transform(color: string | null | undefined): string {
    return color ? vehicleColorLabel(color) : '—';
  }
}

/** `{{ d.vehicle.type | vehicleType }}` — "Car" → "سيارة". */
@Pipe({ name: 'vehicleType', standalone: true })
export class VehicleTypePipe implements PipeTransform {
  transform(type: string | null | undefined): string {
    return vehicleTypeLabel(type);
  }
}

export const DRIVER_PIPES = [VehiclePipe, VehicleColorPipe, VehicleTypePipe] as const;
