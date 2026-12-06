import { MatchInvitationsService } from "./invitations.service";
import { MatchInvitationsResolver } from "./invitations.resolver";
import {Module} from '@nestjs/common'; import {MatchesService} from './matches.service'; import {MatchesResolver,PublicMatchHistoryResolver} from './matches.resolver'; import {AuthModule} from '../auth/auth.module'; @Module({imports:[AuthModule],providers:[MatchInvitationsService,MatchInvitationsResolver,MatchesService,MatchesResolver,PublicMatchHistoryResolver]}) export class MatchesModule{}
