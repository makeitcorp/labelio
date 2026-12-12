// TypeScript 기본 타입에 없는 장치 API 중 쓰는 부분만
export interface BleCharacteristic extends EventTarget {
  uuid: string;
  value?: DataView;
  properties: { write: boolean; writeWithoutResponse: boolean; notify: boolean; indicate: boolean };
  writeValueWithResponse(data: BufferSource): Promise<void>;
  writeValueWithoutResponse(data: BufferSource): Promise<void>;
  startNotifications(): Promise<unknown>;
}

export interface BleDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<{
      getPrimaryServices(): Promise<
        { uuid: string; getCharacteristics(): Promise<BleCharacteristic[]> }[]
      >;
    }>;
    disconnect(): void;
  };
}

export interface BluetoothApi {
  requestDevice(options: object): Promise<BleDevice>;
  /** 아직 실험 기능이라 없는 브라우저가 많다 */
  getDevices?(): Promise<BleDevice[]>;
}

export interface SerialPortLike extends EventTarget {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo(): { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: number | string };
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}

export interface SerialApi {
  requestPort(): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}

interface UsbAlternate {
  alternateSetting: number;
  interfaceClass: number;
  endpoints: { endpointNumber: number; direction: "in" | "out"; type: string }[];
}

export interface UsbDevice {
  vendorId: number;
  productId: number;
  serialNumber?: string | null;
  productName?: string | null;
  opened: boolean;
  configuration: { interfaces: { interfaceNumber: number; alternates: UsbAlternate[] }[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  selectAlternateInterface(n: number, alternate: number): Promise<void>;
  transferOut(endpoint: number, data: BufferSource): Promise<{ status?: string; bytesWritten: number }>;
  transferIn(endpoint: number, length: number): Promise<{ status?: string; data?: DataView }>;
}

export interface UsbApi {
  requestDevice(options: object): Promise<UsbDevice>;
  getDevices(): Promise<UsbDevice[]>;
}

export interface DeviceApis {
  bluetooth?: BluetoothApi;
  serial?: SerialApi;
  usb?: UsbApi;
}

export const browserApis = (): DeviceApis =>
  typeof navigator === "undefined" ? {} : (navigator as DeviceApis);
