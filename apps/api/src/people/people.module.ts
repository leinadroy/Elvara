import { Module } from '@nestjs/common';
import {
  EmployeesController,
  GuardianPortalController,
  GuardiansController,
  MeController,
  StudentGuardiansController,
  StudentsController,
} from './people.controller.js';
import { EmployeesService } from './employees.service.js';
import { GuardiansService } from './guardians.service.js';
import { StudentsService } from './students.service.js';
import { SearchController } from './search.controller.js';
import { DashboardController } from './dashboard.controller.js';
import { AcademicsModule } from '../academics/academics.module.js';
import { ServicesModule } from '../services/services.module.js';
import { StaffModule } from '../staff/staff.module.js';

import { SecurityModule } from '../security/security.module.js';
import { SafetyModule } from '../safety/safety.module.js';
import { CanteenModule } from '../canteen/canteen.module.js';
import { TransportModule } from '../transport/transport.module.js';
import { FinanceModule } from '../finance/finance.module.js';
@Module({
  imports: [AcademicsModule, StaffModule, ServicesModule, SecurityModule, CanteenModule, TransportModule, SafetyModule, FinanceModule],
  controllers: [StudentsController, StudentGuardiansController, EmployeesController, GuardiansController, GuardianPortalController, MeController, SearchController, DashboardController],
  providers: [StudentsService, EmployeesService, GuardiansService],
  exports: [StudentsService],
})
export class PeopleModule {}
