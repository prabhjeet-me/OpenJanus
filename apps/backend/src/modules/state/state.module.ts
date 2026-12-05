import { Global, Module } from '@nestjs/common';
import { StateService } from './state.service.js';

@Global()
@Module({
  providers: [StateService],
  exports: [StateService],
})
export class StateModule {}
