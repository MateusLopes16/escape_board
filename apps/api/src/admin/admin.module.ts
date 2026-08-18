import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  // AuthModule provides SessionService, which AuthGuard needs when Nest builds
  // the guards declared on AdminController.
  imports: [AuthModule],
  controllers: [AdminController],
})
export class AdminModule {}
