import {Ped} from './ped';
import {Vehicle} from './vehicle';
export class Cop {
  ped=new Ped(3); foot=false;
  constructor(public car:Vehicle){this.ped.cop=true;this.ped.active=false}
  clear(){if(!this.car.occupied){this.car.active=false;this.car.police=false}this.ped.active=false;this.foot=false}
}
